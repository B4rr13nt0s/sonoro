// Orquestación de un evento del webhook, de punta a punta (spec § Recorrido de
// un mensaje, § Quién tiene el chat): repetidos, historial, dueño del chat,
// pausa, candado por chat, espera de ráfaga, turno con Claude, relectura del
// dueño antes de enviar y traspasos. Todo lo de afuera llega en `Dependencias`,
// así las pruebas no tocan Zernio, Claude ni Redis.
//
// Para Task 9: un `Almacen` por evento, y el MISMO en toda la llamada. El
// token del candado vive en la instancia del almacén (almacen.ts), así que
// tomarlo con uno y soltarlo con otro no lo suelta: queda tomado hasta que vence.
// Los mensajes de un mismo POST se procesan EN ORDEN, uno tras otro (en
// paralelo, el segundo encontraría el candado tomado por el primero y no
// cambiaría nada, pero el orden del historial dependería del azar). Y el
// cliente de Anthropic lleva un tiempo límite tal que la espera de ráfaga más
// MAX_VUELTAS turnos quepan en el `maxDuration` de la ruta, que a su vez no
// pasa de CANDADO_MS.
//
// Dos candados por chat, con claves distintas: el de CONTESTAR (`numero`,
// largo, uno solo contesta a la vez) y el de ESCRITURA (`numero:escritura`,
// corto). Cada lectura-modificación-escritura de Redis (historial y estado)
// se hace con el de escritura tomado y relee adentro: sin él, dos eventos a la
// vez se pisaban (se perdían mensajes, o un texto del cliente devolvía al bot
// un chat que el eco de Byron acababa de pasarle). Nunca se escribe sin él.
//
// El bot nunca inicia una conversación: solo envía en respuesta a un mensaje
// del cliente recibido en este mismo procesamiento (o en la ráfaga que este
// procesamiento atiende con el candado).

import { createHash } from "node:crypto";

import type { ResultadoTurno, responderTurno } from "./agente.ts";
import type { Almacen, EntradaHistorial } from "./almacen.ts";
import { configInicial, enListaDePrueba, type EntornoBot } from "./config.ts";
import {
  MOTIVO_ENVIO_FALLIDO,
  MOTIVO_ENVIO_INCIERTO,
  MOTIVO_SIN_VUELTAS,
  MOTIVO_TOPE,
  TOPE_DIARIO,
  aplicarEvento,
  contarRespuesta,
  diaGuatemala,
  pasarAByron,
  sumarPrecios,
  type Accion,
  type EstadoChat,
  type RespuestaDescartada,
} from "./dueno.ts";
import { ENVIO_INCIERTO, numeroOculto } from "./zernio.ts";
import { FRASE_ESPERA, FRASE_TRASPASO } from "./textos.ts";
import type { ClaseNoTexto, EventoWhatsApp } from "./webhook.ts";

/** Cuánto se espera, con el candado tomado, a que el cliente termine de escribir. */
export const ESPERA_RAFAGA_MS = 3000;
/**
 * Turnos de Claude como máximo por procesamiento (mensajes que llegan mientras
 * se contesta). Al acabarse con mensajes pendientes, el chat pasa a Byron. Si
 * antes se acaba el tiempo de la función, `clienteConPlazo` (ruta.ts) hace
 * fallar la llamada y también pasa a Byron.
 */
export const MAX_VUELTAS = 6;
/**
 * Vida del candado. Cubre la espera y los turnos con herramientas; si el
 * proceso muere con el candado tomado, el chat queda sin bot hasta que vence.
 * Debe ser al menos el `maxDuration` de la ruta (Task 9): si vence antes de
 * terminar, otro evento podría contestar en paralelo.
 */
export const CANDADO_MS = 300_000;
/** Vida del candado de escritura: unas pocas operaciones de Redis. */
export const ESCRITURA_MS = 5000;
/**
 * Cada cuánto se reintenta tomar el candado de escritura, y hasta cuándo. La
 * espera es MAYOR que ESCRITURA_MS a propósito: si quien lo tenía se cayó sin
 * soltarlo, vence antes de rendirse. Rendirse solo pasa con disputa continua,
 * que en un solo chat no ocurre (el evento ya está marcado como visto y Zernio
 * no lo reintenta: se perdería).
 */
export const PASO_ESCRITURA_MS = 25;
export const ESPERA_ESCRITURA_MAX_MS = 8000;

/**
 * Vida de la huella de un envío del bot (`anotarEnvio`): de sobra para que
 * llegue su eco, si Zernio lo manda, y poco para que una huella vieja tape un
 * mensaje de Byron con el mismo texto.
 */
export const VIDA_ENVIO_MS = 120_000;
/**
 * Un mensaje del cliente más viejo que esto se guarda pero no se contesta: los
 * repetidos se recuerdan un día (`wa:visto`) y fuera de la ventana de 24 horas
 * de Meta el envío fallaría igual.
 */
export const VIGENCIA_EVENTO_MS = 24 * 60 * 60 * 1000;

/**
 * Huella de un texto para reconocer el eco de un envío del bot: sha-256 del
 * texto normalizado (NFC, espacios colapsados, sin orillas). Se guarda la
 * huella y no el texto.
 */
export function huellaTexto(texto: string): string {
  const normal = texto.normalize("NFC").replace(/\s+/g, " ").trim();
  return createHash("sha256").update(normal).digest("hex");
}

const ETIQUETA_NO_TEXTO: Record<ClaseNoTexto, string> = {
  audio: "[audio]",
  imagen: "[foto]",
  video: "[video]",
  documento: "[documento]",
  sticker: "[sticker]",
  ubicacion: "[ubicación]",
  otro: "[otro]",
};

export interface Dependencias {
  almacen: Almacen;
  entorno: EntornoBot;
  /**
   * Envía un texto por la conversación de Zernio (o al número, si no hay);
   * devuelve el id del mensaje (o null). Lanza si falla.
   */
  enviar: (
    destino: { numero: string; conversacion?: string },
    texto: string,
  ) => Promise<string | null>;
  turno: (
    e: Omit<Parameters<typeof responderTurno>[0], "cliente" | "ctx" | "negocio">,
  ) => Promise<ResultadoTurno>;
  esperar: (ms: number) => Promise<void>;
  ahora: () => Date;
}

/** `ts`: el del evento, ya acotado a `ahora` (procesarEvento). */
function entradaDelEvento(evento: EventoWhatsApp, ts: number): EntradaHistorial | null {
  switch (evento.tipo) {
    case "texto":
      return { autor: "cliente", texto: evento.texto, ts };
    case "no_texto":
      return { autor: "cliente", texto: ETIQUETA_NO_TEXTO[evento.clase], ts };
    case "eco":
      // Un eco sin texto (una foto que mandó Byron) cambia el dueño, pero no entra al historial.
      return evento.texto === null ? null : { autor: "byron", texto: evento.texto, ts };
  }
}

/**
 * Corre `f` con el candado de escritura del chat. Lo intenta cada
 * PASO_ESCRITURA_MS hasta ESPERA_ESCRITURA_MAX_MS; si no lo consigue, deja una
 * línea al log y devuelve false sin correr `f` (no se escribe sin candado).
 * Dentro de `f` se relee todo: nada leído afuera sirve para escribir.
 *
 * Exportada porque TODO el que escribe el estado o el historial de un chat la
 * usa, no solo el webhook: «Devolver al bot» de /admin/bot (panel.ts) también. Con
 * el mismo `almacen` para tomar y soltar (el token vive en la instancia).
 */
export async function conCandadoDeEscritura(
  almacen: Almacen,
  numero: string,
  esperar: (ms: number) => Promise<void>,
  que: string,
  f: () => Promise<void>,
): Promise<boolean> {
  const clave = `${numero}:escritura`;
  for (let esperado = 0; !(await almacen.tomarCandado(clave, ESCRITURA_MS));) {
    if (esperado >= ESPERA_ESCRITURA_MAX_MS) {
      console.error(
        `[bot] chat ${numeroOculto(numero)}: sin candado de escritura (${que}); se abandona`,
      );
      return false;
    }
    await esperar(PASO_ESCRITURA_MS);
    esperado += PASO_ESCRITURA_MS;
  }
  try {
    await f();
  } finally {
    await almacen.soltarCandado(clave);
  }
  return true;
}

function conEscritura(
  numero: string,
  deps: Dependencias,
  que: string,
  f: () => Promise<void>,
): Promise<boolean> {
  return conCandadoDeEscritura(deps.almacen, numero, deps.esperar, que, f);
}

/**
 * Con el candado de escritura tomado. Un mensaje de Byron que llega tarde va en
 * su hora y no al final: detrás de lo que el cliente escribió después, parecía
 * contestarlo.
 */
async function agregarAlHistorial(
  almacen: Almacen,
  numero: string,
  entrada: EntradaHistorial,
): Promise<void> {
  const historial = await almacen.leerHistorial(numero);
  const corte =
    entrada.autor === "byron"
      ? historial.findLastIndex((h) => h.ts <= entrada.ts) + 1
      : historial.length;
  await almacen.guardarHistorial(numero, historial.toSpliced(corte, 0, entrada));
}

const pendientes = (historial: EntradaHistorial[]) =>
  historial.filter((h) => h.autor === "cliente" && !h.respondida);

const clave = (h: EntradaHistorial) => `${h.ts}\u0000${h.texto}`;

function respuestasDeHoy(estado: EstadoChat, ahora: Date): number {
  return estado.dia === diaGuatemala(ahora) ? estado.respuestasHoy : 0;
}

/**
 * Envía un texto y lo recuerda dos veces, por si Zernio devolviera como eco
 * (`message.sent`) lo que mandó el bot y le pasara el chat a Byron:
 * ANTES de enviar anota la huella del texto (el eco es otro webhook y puede
 * llegar antes de que Zernio responda este envío; `procesarEvento` lo reconoce
 * por la huella), y después marca su id como visto. «incierto»: Zernio no
 * confirmó, y el mensaje quizá llegó.
 */
async function enviarYRecordar(
  numero: string,
  texto: string,
  deps: Dependencias,
): Promise<"enviado" | "incierto" | "fallo"> {
  await deps.almacen.anotarEnvio(numero, huellaTexto(texto), VIDA_ENVIO_MS);
  // Para entonces el evento ya guardó su conversación: cubre la respuesta, la
  // frase de espera y el aviso. Un BSUID sin conversación lanza y cae abajo.
  const conversacion = (await deps.almacen.leerChat(numero))?.conversacion;
  let id: string | null;
  try {
    id = await deps.enviar({ numero, conversacion }, texto);
  } catch (error) {
    const detalle =
      error instanceof Error ? `${error.name}: ${error.message}` : "error desconocido";
    console.error(
      `[bot] no se pudo enviar al chat ${numeroOculto(numero)}: ${detalle.slice(0, 200)}`,
    );
    return error instanceof Error && error.name === ENVIO_INCIERTO ? "incierto" : "fallo";
  }
  if (id) await deps.almacen.marcarVisto(id);
  return "enviado";
}

/** ¿Lo último que escribió el bot le pide una foto al cliente? */
function pidioFoto(historial: EntradaHistorial[]): boolean {
  const ultimo = historial.findLast((h) => h.autor === "bot");
  return ultimo !== undefined && /\bfoto(?:s|graf[ií]as?)?\b/iu.test(ultimo.texto);
}

/** La frase que recibe el cliente cuando un turno pasa el chat a Byron. */
export function avisoDe(r: Extract<ResultadoTurno, { tipo: "traspaso" }>): string {
  return r.pidioPersona ? FRASE_TRASPASO : (r.mensaje ?? FRASE_ESPERA);
}

/**
 * Lo que recibe el cliente al pasar el chat a Byron: FRASE_TRASPASO solo si
 * pidió una persona; en lo demás, FRASE_ESPERA o el mensaje del turno (`avisoDe`).
 * Con el bot en pausa no sale nada: el chat igual queda con Byron.
 */
async function enviarAviso(numero: string, frase: string, deps: Dependencias): Promise<void> {
  if (await deps.almacen.leerPausa()) return;
  if ((await enviarYRecordar(numero, frase, deps)) === "fallo") return;
  await conEscritura(numero, deps, "aviso de traspaso", () =>
    agregarAlHistorial(deps.almacen, numero, {
      autor: "bot",
      texto: frase,
      ts: deps.ahora().getTime(),
    }),
  );
}

/** Pasa el chat a Byron sobre el estado releído con el candado de escritura. */
async function guardarConByron(
  numero: string,
  motivo: string,
  deps: Dependencias,
  descartada?: RespuestaDescartada,
): Promise<boolean> {
  return conEscritura(numero, deps, "pasar a Byron", async () => {
    const ahora = deps.ahora();
    const actual = await deps.almacen.leerChat(numero);
    const base = actual ?? aplicarEvento(null, { tipo: "devolver" }, ahora).estado;
    await deps.almacen.guardarChat(numero, {
      ...pasarAByron(base, motivo, ahora),
      ...(descartada ? { descartada } : {}),
    });
  });
}

/**
 * Las vueltas con el candado tomado. `listo`: salió porque no quedaba nada
 * sin contestar (puede valer la pena mirar otra vez al soltar el candado);
 * si no, salió por otra razón (dueño, pausa, tope, traspaso, error, vueltas).
 */
async function contestar(
  numero: string,
  deps: Dependencias,
  maxVueltas: number,
): Promise<{ listo: boolean; vueltas: number }> {
  const { almacen } = deps;
  let vueltas = 0;
  const fin = () => ({ listo: false, vueltas });

  for (;;) {
    const historial = await almacen.leerHistorial(numero);
    const estado = await almacen.leerChat(numero);
    if (!estado || estado.dueno !== "bot") return fin();
    const sinContestar = pendientes(historial);
    if (sinContestar.length === 0) return { listo: true, vueltas };
    if (await almacen.leerPausa()) return fin();
    if (vueltas >= maxVueltas) {
      // Solo el conteo: nada del texto ni el número completo. El chat pasa a
      // Byron: si no, lo último que escribió quedaba sin respuesta y sin
      // aparecer en /admin/bot.
      console.error(
        `[bot] chat ${numeroOculto(numero)}: se acabaron las vueltas con pendientes=${sinContestar.length}`,
      );
      if (await guardarConByron(numero, MOTIVO_SIN_VUELTAS, deps)) {
        await enviarAviso(numero, FRASE_ESPERA, deps);
      }
      return fin();
    }

    const ahora = deps.ahora();
    // El tope se revisa en cada vuelta: un mensaje que entró con 49
    // respuestas mientras se contestaba la 50 no recibe la 51.
    if (respuestasDeHoy(estado, ahora) >= TOPE_DIARIO) {
      if (await guardarConByron(numero, MOTIVO_TOPE, deps)) {
        await enviarAviso(numero, FRASE_ESPERA, deps);
      }
      return fin();
    }

    vueltas += 1;
    const config = (await almacen.leerConfig()) ?? configInicial(process.env);
    const r = await deps.turno({ historial, config, preciosPrevios: estado.precios, ahora });

    // Byron pudo escribir desde la app mientras Claude generaba: se relee el
    // dueño y, si cambió, lo generado se descarta.
    const antesDeEnviar = await almacen.leerChat(numero);
    if (!antesDeEnviar || antesDeEnviar.dueno !== "bot") return fin();

    if (r.tipo === "traspaso") {
      if (await guardarConByron(numero, r.motivo, deps)) {
        await enviarAviso(numero, avisoDe(r), deps);
      }
      return fin();
    }
    if (r.tipo === "traspaso_silencioso") {
      // Sin el texto del cliente ni el número completo.
      console.error(
        `[bot] chat ${numeroOculto(numero)} pasó a Byron sin aviso causa=${r.causa} ` +
          `status=${r.status ?? "-"}`,
      );
      await guardarConByron(numero, r.motivo, deps, r.descartada);
      return fin();
    }

    // La pausa también pudo ponerse mientras Claude generaba.
    if (await almacen.leerPausa()) return fin();
    const envio = await enviarYRecordar(numero, r.texto, deps);
    if (envio === "fallo") {
      // Sin esto el cliente se quedaba sin respuesta y sin salir en /admin/bot.
      await guardarConByron(numero, MOTIVO_ENVIO_FALLIDO, deps);
      return fin();
    }

    // Lo de después del envío, todo junto con el candado de escritura y
    // releyendo: si un eco pasó el chat a Byron durante el envío, no se pisa.
    const guardado = await conEscritura(numero, deps, "después de enviar", async () => {
      const momento = deps.ahora();
      // Solo se marcan los mensajes que vio este turno; lo que llegó mientras
      // tanto queda para la vuelta siguiente.
      const vistos = new Set(sinContestar.map(clave));
      const actual = await almacen.leerHistorial(numero);
      const marcado = actual.map((h) =>
        h.autor === "cliente" && !h.respondida && vistos.has(clave(h))
          ? { ...h, respondida: true }
          : h,
      );
      // La respuesta va justo después de lo último que vio este turno, no al
      // final: lo que llegó mientras se generaba quedó sin contestar, y con la
      // respuesta detrás el turno siguiente la descartaba (mensajesDelHistorial
      // termina en el cliente) y volvía a contestar lo anterior.
      const delTurno = new Set(historial.map(clave));
      const corte = marcado.findLastIndex((h) => delTurno.has(clave(h))) + 1;
      marcado.splice(corte, 0, { autor: "bot", texto: r.texto, ts: momento.getTime() });
      await almacen.guardarHistorial(numero, marcado);
      const fresco = (await almacen.leerChat(numero)) ?? antesDeEnviar;
      const contado = contarRespuesta(fresco, momento);
      await almacen.guardarChat(numero, {
        ...contado,
        precios: sumarPrecios(contado.precios, r.precios),
      });
    });
    if (!guardado) return fin();
    if (envio === "incierto") {
      // La respuesta quedó guardada como dada, para no repetirla; si no llegó,
      // la ve Byron en /admin/bot.
      await guardarConByron(numero, MOTIVO_ENVIO_INCIERTO, deps);
      return fin();
    }
  }
}

/**
 * La clave del chat. Un cliente que empezó sin número visible puede llegar
 * después con él (por ejemplo, si Byron lo guarda como contacto): sigue siendo
 * el mismo chat, con su dueño y su historial, y se le contesta al BSUID.
 */
async function claveDelChat(evento: EventoWhatsApp, almacen: Almacen): Promise<string> {
  const { numero, bsuid } = evento;
  if (bsuid === undefined || (await almacen.leerChat(numero))) return numero;
  return (await almacen.leerChat(bsuid)) ? bsuid : numero;
}

/**
 * Procesa un evento del webhook. Lanza solo si falla el almacén (Task 9 lo
 * registra); un error al enviar se registra aquí y no se reintenta.
 */
export async function procesarEvento(evento: EventoWhatsApp, deps: Dependencias): Promise<void> {
  const { almacen } = deps;

  // 1. Fuera de la lista de prueba: ni se guarda ni se marca como visto.
  if (!enListaDePrueba(evento.numero, deps.entorno.numerosPrueba)) return;
  // 2. Zernio reintenta lo que no recibió a tiempo: se procesa una sola vez.
  if (!(await almacen.marcarVisto(evento.id))) return;
  const numero = await claveDelChat(evento, almacen);

  // El eco de lo que envió el bot (anotado antes de enviar): ni cambia el
  // dueño ni entra al historial como de Byron. Cada envío descuenta un eco.
  if (
    evento.tipo === "eco" &&
    evento.texto !== null &&
    (await almacen.consumirEnvio(numero, huellaTexto(evento.texto)))
  ) {
    return;
  }

  // Un `ts` en el futuro (reloj de Zernio, o un payload raro) no puede llevar el
  // vencimiento más allá de 30 días desde hoy.
  const ahoraMs = deps.ahora().getTime();
  const ts = Math.min(evento.ts, ahoraMs);

  // 3 y 4. Historial y dueño del chat, juntos con el candado de escritura.
  const entrada = entradaDelEvento(evento, ts);
  // Se asigna dentro del callback: `as` evita que TS lo estreche a "nada".
  let accion = "nada" as Accion;
  const escrito = await conEscritura(numero, deps, "evento", async () => {
    if (entrada) await agregarAlHistorial(almacen, numero, entrada);
    const r = aplicarEvento(
      await almacen.leerChat(numero),
      evento,
      deps.ahora(),
      pidioFoto(await almacen.leerHistorial(numero)),
    );
    // La conversación más reciente de Zernio: con ella se contesta.
    if (evento.conversacion) r.estado.conversacion = evento.conversacion;
    // Todo evento es un mensaje y mueve el ancla de los 30 días, también el
    // que no entra al historial (el eco de una foto de Byron).
    await almacen.guardarChat(numero, r.estado, ts);
    accion = r.accion;
  });
  if (!escrito) return;
  // Un mensaje de hace más de 24 horas queda guardado, sin respuesta: ni la
  // frase de espera ni un turno con Claude.
  if (ahoraMs - ts > VIGENCIA_EVENTO_MS) return;
  if (accion === "traspasar") {
    await enviarAviso(numero, FRASE_ESPERA, deps);
    return;
  }
  if (accion === "nada") return;

  // 5. Pausa global: el chat queda sin respuesta del bot.
  if (await almacen.leerPausa()) return;

  // 6. Candado. Si otro procesamiento lo tiene, él contesta lo nuevo.
  let restantes = MAX_VUELTAS;
  let primera = true;
  for (;;) {
    if (!(await almacen.tomarCandado(numero, CANDADO_MS))) return;
    let r: { listo: boolean; vueltas: number };
    try {
      if (primera) await deps.esperar(ESPERA_RAFAGA_MS);
      primera = false;
      r = await contestar(numero, deps, restantes);
    } finally {
      await almacen.soltarCandado(numero);
    }
    if (!r.listo) return;
    restantes -= r.vueltas;
    // Un mensaje que llegó entre la última revisión y el soltar encontró el
    // candado tomado y se fue confiando en este procesamiento: se mira otra vez.
    // Sin vueltas restantes también: `contestar` lo pasa a Byron.
    if (pendientes(await almacen.leerHistorial(numero)).length === 0) return;
  }
}
