// Un turno del bot con Claude (spec § Modelo, § Red de seguridad): arma la
// conversación desde el historial, llama a Claude con las herramientas en un
// bucle manual y revisa el texto final antes de devolverlo. No envía nada: lo
// que devuelve lo decide Task 8 (enviar, pasar a Byron, callar).
//
// El cliente de Claude se inyecta (`ClienteClaude`), así las pruebas usan uno
// falso, sin red ni clave. Se llama por `client.beta.messages` porque las
// herramientas están tipadas como `BetaTool` (herramientas.ts); la petición no
// lleva ningún `betas`.
//
// Sin respaldo del servidor (`fallbacks`) en ningún modelo: el de Sonnet 5.5 es
// Sonnet 5, que rechaza los mensajes `role: "system"` a mitad de la
// conversación (la hora y las correcciones), y la petición entera daría 400.
// Un rechazo pasa el chat a Byron.
import type Anthropic from "@anthropic-ai/sdk";
import type {
  BetaContentBlock,
  BetaMessage,
  BetaMessageParam,
  BetaToolResultBlockParam,
  BetaToolUseBlock,
  MessageCreateParamsNonStreaming,
} from "@anthropic-ai/sdk/resources/beta/messages/messages";

import type { EntradaHistorial } from "./almacen.ts";
import type { ContextoBot } from "./catalogo.ts";
import type { ConfigBot } from "./config.ts";
import type { PreciosDelChat, RespuestaDescartada } from "./dueno.ts";
import { ejecutarHerramienta, HERRAMIENTAS } from "./herramientas.ts";
import {
  ETIQUETA_SISTEMA,
  FIN_BYRON,
  instruccionesBot,
  PREFIJO_BYRON,
  type DatosNegocio,
} from "./instrucciones.ts";
import { montosDeLaPersona, revisarRespuesta } from "./seguridad.ts";

export type ClienteClaude = Pick<Anthropic, "beta">;

// El tipo vive en dueno.ts (se guarda con el chat); se reexporta por comodidad.
export type { PreciosDelChat };

/** Por qué el bot calló. Interno (log, /admin/bot): nunca se le muestra al cliente. */
export type CausaSilencio =
  | "error_api"
  | "error_interno"
  | "rechazo"
  | "max_tokens"
  | "stop_inesperado"
  | "sin_texto"
  | "sin_historial"
  | "rondas"
  | "revision";

export type ResultadoTurno =
  | { tipo: "texto"; texto: string; precios: PreciosDelChat }
  /** `pidioPersona`: el cliente pidió hablar con alguien; decide la frase que recibe. */
  // `mensaje`: lo que recibe el cliente en lugar de la frase fija (compatibilidad
  // por confirmar con el instalador); ya pasó la revisión.
  | { tipo: "traspaso"; motivo: string; pidioPersona: boolean; mensaje?: string }
  | {
      tipo: "traspaso_silencioso";
      motivo: string;
      causa: CausaSilencio;
      /** Solo con la causa «revision»: lo que no se envió y por qué. */
      descartada?: RespuestaDescartada;
      /** Solo con un error: el estado HTTP, si lo hubo. */
      status?: number;
      /** Solo con un error: el `type` del error de la API, o el nombre del error. */
      errorTipo?: string;
    };

export { PREFIJO_BYRON };
export const MAX_RONDAS_HERRAMIENTAS = 5;
// Incluye el razonamiento adaptativo: thinking y texto salen del mismo tope.
const MAX_TOKENS = 4000;
const MAX_MOTIVO = 200;
const MOTIVO_NO_PUDO = "El bot no pudo responder";
const MOTIVO_REVISION = "Respuesta descartada por la revisión";
const MOTIVO_TRASPASO_DEFECTO = "El bot pidió pasar a Byron";
const ZONA = "America/Guatemala";

// Lo que un cliente podría escribir para hacerse pasar por Byron o por el
// sistema: «[escrito por byron …]», «[ Sistema de Sonoro ]», en cualquier
// mayúscula y con cualquier espacio, en cualquier parte del mensaje.
const ETIQUETA_FALSA =
  /\[\s*(?:escrito\s+por\s+byron|fin\s+de\s+lo\s+escrito|sistema)\b[^\]]*\]/giu;

// Quitar la etiqueta no basta: con una dentro de otra, al quitar la de adentro
// quedaba armada la de afuera. Por eso, además, al texto del cliente no le
// queda ningún corchete (ni los que se ven como tales): las marcas del sistema
// son las únicas entre corchetes.
function sinEtiquetasFalsas(texto: string): string {
  return texto
    .replace(ETIQUETA_FALSA, " ")
    .replace(/[[［【〔⟦]/g, "(")
    .replace(/[\]］】〕⟧]/g, ")")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/**
 * El historial como mensajes de la API: el cliente y Byron como `user` (lo de
 * Byron con su prefijo), el bot como `assistant`, con los consecutivos del
 * mismo rol juntos. La conversación empieza y termina con `user`: lo del bot
 * antes del primer mensaje del cliente, o después del último, se deja fuera.
 * Un cliente que escribe el prefijo de Byron o la etiqueta del sistema no se
 * hace pasar por ellos: se le quitan.
 */
function mensajesDelHistorial(historial: EntradaHistorial[]): BetaMessageParam[] {
  const mensajes: { role: "user" | "assistant"; partes: string[] }[] = [];
  for (const e of historial) {
    const role = e.autor === "bot" ? "assistant" : "user";
    const texto =
      e.autor === "byron"
        ? `${PREFIJO_BYRON} ${e.texto} ${FIN_BYRON}`
        : e.autor === "cliente"
          ? sinEtiquetasFalsas(e.texto)
          : e.texto;
    if (!texto.trim()) continue;
    if (mensajes.length === 0 && role === "assistant") continue;
    const ultimo = mensajes.at(-1);
    if (ultimo?.role === role) ultimo.partes.push(texto);
    else mensajes.push({ role, partes: [texto] });
  }
  while (mensajes.at(-1)?.role === "assistant") mensajes.pop();
  return mensajes.map((m) => ({ role: m.role, content: m.partes.join("\n\n") }));
}

/** La hora de Guatemala en palabras, para el mensaje `system` del turno. */
function mensajeHora(ahora: Date): string {
  const fecha = new Intl.DateTimeFormat("es-GT", {
    timeZone: ZONA,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(ahora);
  const hora = new Intl.DateTimeFormat("es-GT", {
    timeZone: ZONA,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(ahora);
  return `${ETIQUETA_SISTEMA} Ahora en Guatemala es ${fecha}, ${hora} h.`;
}

function motivoValido(input: unknown): string {
  const motivo =
    typeof input === "object" && input !== null
      ? (input as { motivo?: unknown }).motivo
      : undefined;
  if (typeof motivo !== "string" || !motivo.trim()) return MOTIVO_TRASPASO_DEFECTO;
  return motivo.trim().slice(0, MAX_MOTIVO);
}

function pidioPersona(input: unknown): boolean {
  return (
    typeof input === "object" &&
    input !== null &&
    (input as { pidio_persona?: unknown }).pidio_persona === true
  );
}

/** Solo vale si de verdad remite al instalador: para lo demás está la frase fija. */
function mensajeTraspaso(input: unknown): string | null {
  const mensaje =
    typeof input === "object" && input !== null
      ? (input as { mensaje?: unknown }).mensaje
      : undefined;
  return typeof mensaje === "string" && /instalador/iu.test(mensaje) ? mensaje.trim() : null;
}

function textoDe(content: BetaContentBlock[]): string {
  return content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("\n\n")
    .trim();
}

const unicos = (xs: Iterable<number>) => [...new Set(xs)].sort((a, b) => a - b);

/** El estado HTTP y el tipo de un error del SDK, sin su mensaje (puede traer lo del cliente). */
function datosDelError(error: unknown): { status?: number; errorTipo?: string } {
  if (typeof error !== "object" || error === null) return {};
  const { status, type, name } = error as { status?: unknown; type?: unknown; name?: unknown };
  const tipo = typeof type === "string" && type ? type : typeof name === "string" ? name : "";
  return {
    ...(typeof status === "number" ? { status } : {}),
    ...(tipo ? { errorTipo: tipo.slice(0, 60) } : {}),
  };
}

/** Una respuesta del bot a lo que escribió el cliente. Nunca lanza. */
export async function responderTurno(e: {
  historial: EntradaHistorial[];
  config: ConfigBot;
  ctx: ContextoBot;
  negocio: DatosNegocio;
  preciosPrevios: PreciosDelChat;
  ahora: Date;
  cliente: ClienteClaude;
  /** La revisión de sentido (revision.ts), ya con su cliente; sin ella, solo la de montos. */
  revisar?: (texto: string, mensajeCliente: string) => Promise<string | null>;
}): Promise<ResultadoTurno> {
  // Una línea al log por cada silencio: causa, estado y modelo. Nunca el
  // texto del cliente ni el de la respuesta.
  const callar = (
    causa: CausaSilencio,
    extra: { status?: number; errorTipo?: string; descartada?: RespuestaDescartada } = {},
  ): ResultadoTurno => {
    console.error(
      `[bot] traspaso silencioso causa=${causa} status=${extra.status ?? "-"} ` +
        `tipo=${extra.errorTipo ?? "-"} modelo=${e.config.modelo}`,
    );
    return {
      tipo: "traspaso_silencioso",
      motivo: causa === "revision" ? MOTIVO_REVISION : MOTIVO_NO_PUDO,
      causa,
      ...extra,
    };
  };

  const historia = mensajesDelHistorial(e.historial);
  if (historia.length === 0) return callar("sin_historial");

  // Lo permitido: lo de turnos anteriores, más lo que devuelvan las
  // herramientas en este. Los montos que escribió el cliente (su presupuesto)
  // o Byron desde la app (un precio que acordó) se pueden repetir, pero no se
  // guardan: salen del historial en cada turno.
  const productos = new Set(e.preciosPrevios.productos);
  const otros = new Set(e.preciosPrevios.otros);
  const deLasPersonas = e.historial
    .filter((h) => h.autor !== "bot")
    .flatMap((h) => montosDeLaPersona(h.texto));

  const ultimoDelCliente = e.historial.findLast((h) => h.autor === "cliente")?.texto ?? "";
  /** La corrección que pide lo que se va a enviar, o null: primero lo exacto, después el sentido. */
  const correccionDe = async (texto: string): Promise<string | null> =>
    revisarRespuesta(texto, { productos, otros: new Set([...otros, ...deLasPersonas]) }) ??
    (await e.revisar?.(texto, ultimoDelCliente)) ??
    null;

  const messages: BetaMessageParam[] = [
    ...historia,
    { role: "system", content: mensajeHora(e.ahora) },
  ];

  const base: Omit<MessageCreateParamsNonStreaming, "messages"> = {
    model: e.config.modelo,
    max_tokens: MAX_TOKENS,
    system: [
      { type: "text", text: instruccionesBot(e.negocio), cache_control: { type: "ephemeral" } },
    ],
    tools: HERRAMIENTAS,
    output_config: { effort: e.config.esfuerzo },
  };

  let rondas = 0;
  let reintentado = false;

  for (;;) {
    let respuesta: BetaMessage;
    try {
      respuesta = await e.cliente.beta.messages.create({ ...base, messages });
    } catch (error) {
      return callar("error_api", datosDelError(error));
    }
    try {
      if (respuesta.stop_reason === "tool_use") {
        const usos = respuesta.content.filter((b): b is BetaToolUseBlock => b.type === "tool_use");
        // pasar_a_byron gana a cualquier otra herramienta de la misma respuesta.
        const traspaso = usos.find((u) => u.name === "pasar_a_byron");
        if (traspaso) {
          const mensaje = mensajeTraspaso(traspaso.input);
          // Sin reintento: si no pasa la revisión, sale la frase fija.
          const sirve = mensaje !== null && (await correccionDe(mensaje)) === null;
          return {
            tipo: "traspaso",
            motivo: motivoValido(traspaso.input),
            pidioPersona: pidioPersona(traspaso.input),
            ...(sirve ? { mensaje } : {}),
          };
        }
        if (usos.length === 0) return callar("stop_inesperado");

        rondas += 1;
        if (rondas > MAX_RONDAS_HERRAMIENTAS) return callar("rondas");

        // El contenido del asistente vuelve TAL CUAL (con su razonamiento): la
        // API comprueba que el razonamiento repetido no cambió.
        messages.push({ role: "assistant", content: respuesta.content });
        const resultados: BetaToolResultBlockParam[] = [];
        for (const uso of usos) {
          const r = await ejecutarHerramienta(uso.name, uso.input, e.ctx);
          for (const p of r.preciosProducto) productos.add(p);
          for (const p of r.precios) otros.add(p);
          resultados.push({
            type: "tool_result",
            tool_use_id: uso.id,
            content: r.resultado,
            ...(r.esError ? { is_error: true } : {}),
          });
        }
        // Todos los resultados de la ronda en un solo mensaje.
        messages.push({ role: "user", content: resultados });
        continue;
      }

      if (respuesta.stop_reason === "refusal") return callar("rechazo");
      if (respuesta.stop_reason === "max_tokens") return callar("max_tokens");
      if (respuesta.stop_reason !== "end_turn" && respuesta.stop_reason !== "stop_sequence") {
        // pause_turn, ventana de contexto…: no se envía nada.
        return callar("stop_inesperado");
      }

      const texto = textoDe(respuesta.content);
      if (!texto) return callar("sin_texto");

      const correccion = await correccionDe(texto);
      if (correccion === null) {
        return {
          tipo: "texto",
          texto,
          precios: { productos: unicos(productos), otros: unicos(otros) },
        };
      }
      if (reintentado) {
        return callar("revision", { descartada: { texto, porque: correccion } });
      }
      reintentado = true;

      // Un solo reintento: la respuesta rechazada no se repite y la corrección
      // va al final como mensaje `system`. Si lo último ya es uno (la hora, sin
      // herramientas de por medio), se juntan: dos `system` seguidos no valen.
      const aviso =
        `${ETIQUETA_SISTEMA} Su respuesta anterior no se envió al cliente porque no pasó la revisión:\n` +
        `${correccion}\nEscriba la respuesta de nuevo corrigiendo eso.`;
      const ultimo = messages.at(-1);
      if (ultimo?.role === "system" && typeof ultimo.content === "string") {
        messages[messages.length - 1] = {
          role: "system",
          content: `${ultimo.content}\n\n${aviso.slice(ETIQUETA_SISTEMA.length + 1)}`,
        };
      } else {
        messages.push({ role: "system", content: aviso });
      }
    } catch (error) {
      // Una herramienta o la revisión lanzó (no debería: ejecutarHerramienta
      // no lanza). Se trata como falla interna, con el nombre del error.
      return callar("error_interno", datosDelError(error));
    }
  }
}
