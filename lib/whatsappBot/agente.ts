// Un turno del bot con Claude (spec § Modelo, § Red de seguridad): arma la
// conversación desde el historial, llama a Claude con las herramientas en un
// bucle manual y revisa el texto final antes de devolverlo. No envía nada: lo
// que devuelve lo decide Task 8 (enviar, pasar a Byron, callar).
//
// El cliente de Claude se inyecta (`ClienteClaude`), así las pruebas usan uno
// falso, sin red ni clave.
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
import { ejecutarHerramienta, HERRAMIENTAS } from "./herramientas.ts";
import { instruccionesBot, type DatosNegocio } from "./instrucciones.ts";
import { preciosEnTexto, revisarRespuesta } from "./seguridad.ts";

export type ClienteClaude = Pick<Anthropic, "beta">;

/**
 * Los precios que el bot puede escribir, en arreglos (se guardan en JSON con
 * el chat): `productos` son precios de producto (los únicos que se suman),
 * `otros` cuotas, precios antes y topes. Se convierten al `PreciosPermitidos`
 * de seguridad.ts para revisar.
 */
export interface PreciosDelChat {
  productos: number[];
  otros: number[];
}

export type ResultadoTurno =
  | { tipo: "texto"; texto: string; precios: PreciosDelChat }
  | { tipo: "traspaso"; motivo: string }
  | { tipo: "traspaso_silencioso"; motivo: string };

export const PREFIJO_BYRON = "[Escrito por Byron desde la app]";
export const MAX_RONDAS_HERRAMIENTAS = 5;
const MAX_TOKENS = 4000;
const MAX_MOTIVO = 200;
const MOTIVO_NO_PUDO = "El bot no pudo responder";
const MOTIVO_REVISION = "Respuesta descartada por la revisión";
const MOTIVO_TRASPASO_DEFECTO = "El bot pidió pasar a Byron";
const ZONA = "America/Guatemala";

/**
 * El historial como mensajes de la API: el cliente y Byron como `user` (lo de
 * Byron con su prefijo), el bot como `assistant`, con los consecutivos del
 * mismo rol juntos. La conversación empieza y termina con `user`: lo del bot
 * antes del primer mensaje del cliente, o después del último, se deja fuera.
 * Un cliente que escribe el prefijo de Byron no se hace pasar por él: se le
 * quita.
 */
function mensajesDelHistorial(historial: EntradaHistorial[]): BetaMessageParam[] {
  const mensajes: { role: "user" | "assistant"; partes: string[] }[] = [];
  for (const e of historial) {
    const role = e.autor === "bot" ? "assistant" : "user";
    const texto =
      e.autor === "byron"
        ? `${PREFIJO_BYRON} ${e.texto}`
        : e.autor === "cliente"
          ? e.texto.replaceAll(PREFIJO_BYRON, "").trim()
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
  return `Ahora en Guatemala es ${fecha}, ${hora} h.`;
}

function motivoValido(input: unknown): string {
  const motivo =
    typeof input === "object" && input !== null
      ? (input as { motivo?: unknown }).motivo
      : undefined;
  if (typeof motivo !== "string" || !motivo.trim()) return MOTIVO_TRASPASO_DEFECTO;
  return motivo.trim().slice(0, MAX_MOTIVO);
}

function textoDe(content: BetaContentBlock[]): string {
  return content
    .flatMap((b) => (b.type === "text" ? [b.text] : []))
    .join("\n\n")
    .trim();
}

const unicos = (xs: Iterable<number>) => [...new Set(xs)].sort((a, b) => a - b);

/** Una respuesta del bot a lo que escribió el cliente. Nunca lanza. */
export async function responderTurno(e: {
  historial: EntradaHistorial[];
  config: ConfigBot;
  ctx: ContextoBot;
  negocio: DatosNegocio;
  preciosPrevios: PreciosDelChat;
  ahora: Date;
  cliente: ClienteClaude;
}): Promise<ResultadoTurno> {
  const noPudo: ResultadoTurno = { tipo: "traspaso_silencioso", motivo: MOTIVO_NO_PUDO };

  const historia = mensajesDelHistorial(e.historial);
  if (historia.length === 0) return noPudo;

  // Lo permitido: lo de turnos anteriores, más lo que devuelvan las
  // herramientas en este. Los montos que escribió el cliente (su presupuesto)
  // se pueden repetir, pero no se guardan: salen del historial en cada turno.
  const productos = new Set(e.preciosPrevios.productos);
  const otros = new Set(e.preciosPrevios.otros);
  const delCliente = e.historial
    .filter((h) => h.autor === "cliente")
    .flatMap((h) => preciosEnTexto(h.texto));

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
    // Haiku no tiene respaldo del servidor: con él, un rechazo pasa a Byron.
    ...(e.config.modelo === "claude-sonnet-5-5"
      ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
      : {}),
  };

  let rondas = 0;
  let reintentado = false;

  try {
    for (;;) {
      const respuesta: BetaMessage = await e.cliente.beta.messages.create({ ...base, messages });

      if (respuesta.stop_reason === "tool_use") {
        const usos = respuesta.content.filter((b): b is BetaToolUseBlock => b.type === "tool_use");
        // pasar_a_byron gana a cualquier otra herramienta de la misma respuesta.
        const traspaso = usos.find((u) => u.name === "pasar_a_byron");
        if (traspaso) return { tipo: "traspaso", motivo: motivoValido(traspaso.input) };
        if (usos.length === 0) return noPudo;

        rondas += 1;
        if (rondas > MAX_RONDAS_HERRAMIENTAS) return noPudo;

        // El contenido del asistente vuelve TAL CUAL (con su razonamiento): la
        // API comprueba que el razonamiento repetido no cambió.
        messages.push({ role: "assistant", content: respuesta.content });
        const resultados: BetaToolResultBlockParam[] = [];
        for (const uso of usos) {
          const r = await ejecutarHerramienta(uso.name, uso.input, e.ctx);
          for (const p of r.preciosProducto) productos.add(p);
          for (const p of r.precios) otros.add(p);
          resultados.push({ type: "tool_result", tool_use_id: uso.id, content: r.resultado });
        }
        // Todos los resultados de la ronda en un solo mensaje.
        messages.push({ role: "user", content: resultados });
        continue;
      }

      if (respuesta.stop_reason !== "end_turn" && respuesta.stop_reason !== "stop_sequence") {
        // refusal, max_tokens, pause_turn, ventana de contexto…: no se envía nada.
        return noPudo;
      }

      const texto = textoDe(respuesta.content);
      if (!texto) return noPudo;

      const correccion = revisarRespuesta(texto, {
        productos,
        otros: new Set([...otros, ...delCliente]),
      });
      if (correccion === null) {
        return {
          tipo: "texto",
          texto,
          precios: { productos: unicos(productos), otros: unicos(otros) },
        };
      }
      if (reintentado) return { tipo: "traspaso_silencioso", motivo: MOTIVO_REVISION };
      reintentado = true;

      // Un solo reintento: la respuesta rechazada no se repite y la corrección
      // va al final como mensaje `system`. Si lo último ya es uno (la hora, sin
      // herramientas de por medio), se juntan: dos `system` seguidos no valen.
      const aviso =
        "Su respuesta anterior no se envió al cliente porque no pasó la revisión:\n" +
        `${correccion}\nEscriba la respuesta de nuevo corrigiendo eso.`;
      const ultimo = messages.at(-1);
      if (ultimo?.role === "system" && typeof ultimo.content === "string") {
        messages[messages.length - 1] = {
          role: "system",
          content: `${ultimo.content}\n\n${aviso}`,
        };
      } else {
        messages.push({ role: "system", content: aviso });
      }
    }
  } catch {
    return noPudo;
  }
}
