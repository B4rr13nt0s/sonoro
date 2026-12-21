// La lógica de /api/whatsapp/webhook (spec § Recorrido de un mensaje), con
// todo lo de afuera inyectado: la ruta (app/api/whatsapp/webhook/route.ts) solo
// arma las dependencias reales y le pasa `after` como `programar`.
//
// GET: el desafío de suscripción de Meta. POST: el cuerpo crudo, la firma sobre
// esos mismos bytes, 200 de inmediato y los eventos después de la respuesta,
// EN ORDEN y cada uno con su propio almacén (procesar.ts explica por qué).
//
// El bot encendido o apagado lo dice WHATSAPP_BOT_ENABLED (EntornoBot.habilitado,
// spec § Variables de entorno), no el almacén: apagado, el webhook responde 200
// sin leer nada, ni siquiera Redis. La PAUSA de /admin/bot sí vive en el almacén y la
// mira procesarEvento por evento, porque ese evento igual tiene que guardarse.

import { timingSafeEqual } from "node:crypto";

import type { ClienteClaude } from "./agente.ts";
import type { EntornoBot } from "./config.ts";
import { numeroOculto } from "./zernio.ts";
import { procesarEvento, type Dependencias } from "./procesar.ts";
import {
  leerEventos,
  verificarFirma,
  type CabecerasFirma,
  type EventoWhatsApp,
} from "./webhook.ts";

/**
 * Segundos que Vercel deja correr la función, `after()` incluido. Es el máximo
 * del plan Hobby con Fluid compute (vercel.com/docs/functions/configuring-functions/duration,
 * leído el 17 de diciembre de 2026: Hobby 300 s; Pro y Enterprise hasta 800 s).
 * route.ts lo repite como literal —Next lee la configuración del segmento sin
 * ejecutar el módulo— y ruta.test.ts comprueba que coincidan. CANDADO_MS
 * (procesar.ts) es igual: el candado no vence mientras la función vive.
 */
export const DURACION_MAXIMA_S = 300;

/**
 * Lo que se reserva al final de la invocación para lo que viene después de
 * Claude: envío a Meta (10 s de tiempo límite), frase de traspaso, esperas del
 * candado de escritura (hasta 8 s cada una) y los eventos que quedan del POST.
 */
export const RESERVA_FINAL_MS = 60_000;

/** Tope de una llamada a la API de Claude (por intento). */
export const PLAZO_LLAMADA_MS = 60_000;

/** Con menos que esto no se empieza una llamada: no alcanzaría a contestar. */
const MINIMO_LLAMADA_MS = 5_000;

const VACIA = () => new Response(null, { status: 200 });

/** Comparación en tiempo constante; largos distintos → false sin comparar. */
function mismoSecreto(recibido: string, esperado: string): boolean {
  const a = Buffer.from(recibido, "utf8");
  const b = Buffer.from(esperado, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

export function respuestaVerificacion(url: URL, entorno: EntornoBot | null): Response {
  const q = url.searchParams;
  const desafio = q.get("hub.challenge");
  const token = q.get("hub.verify_token");
  if (
    entorno &&
    q.get("hub.mode") === "subscribe" &&
    token !== null &&
    mismoSecreto(token, entorno.webhookSecret) &&
    desafio !== null
  ) {
    return new Response(desafio, {
      status: 200,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }
  return new Response(null, { status: 403 });
}

export interface DependenciasRuta {
  entorno: EntornoBot | null;
  /** `after` de next/server en la ruta; en las pruebas, una lista. */
  programar: (trabajo: () => Promise<void>) => void;
  /** Dependencias NUEVAS para un evento: un almacén por evento. */
  crearDeps: (entorno: EntornoBot) => Dependencias;
  procesar?: (evento: EventoWhatsApp, deps: Dependencias) => Promise<void>;
  /** Cuándo empezó la invocación (ms), para el plazo de Claude (`venceClaude`). */
  inicio: number;
  reloj?: () => number;
}

/** Nombre y mensaje del error para el log, sin números largos (claves de Redis llevan el teléfono). */
function errorParaLog(error: unknown): string {
  if (!(error instanceof Error)) return typeof error;
  // El mensaje puede traer lo que el cliente escribió (un error de Redis cita
  // el comando): solo se deja pasar el de errores propios, conocidos.
  const conocido = /^Falta la conexión a Upstash/.test(error.message);
  return conocido ? `${error.name}: ${error.message.slice(0, 120)}` : error.name;
}

/**
 * Uno tras otro. Pasado el plazo de Claude no se empieza ningún evento más:
 * la función moriría a media tarea (quizá a medio envío o con el candado
 * tomado). Lo que queda se pierde para el bot —Meta ya recibió su 200— y
 * Byron lo ve sin contestar en su app (spec § Recorrido de un mensaje).
 */
async function procesarEnOrden(
  eventos: EventoWhatsApp[],
  entorno: EntornoBot,
  d: DependenciasRuta,
  procesar: NonNullable<DependenciasRuta["procesar"]>,
): Promise<void> {
  const reloj = d.reloj ?? Date.now;
  const vence = venceClaude(d.inicio);
  for (const [i, evento] of eventos.entries()) {
    if (reloj() >= vence) {
      console.error(
        `[bot] sin tiempo en esta invocación: ${eventos.length - i} eventos sin procesar`,
      );
      return;
    }
    try {
      await procesar(evento, d.crearDeps(entorno));
    } catch (error) {
      console.error(
        `[bot] falló el evento ${evento.tipo} del chat ${numeroOculto(evento.numero)}: ${errorParaLog(error)}`,
      );
    }
  }
}

/**
 * `cuerpo` son los bytes crudos de la petición: la firma se calcula sobre
 * ellos, no sobre un texto decodificado. `cabeceras` son las de Standard
 * Webhooks que manda Zernio (webhook.ts). Nunca lanza.
 */
export async function manejarPost(
  cuerpo: Uint8Array,
  cabeceras: CabecerasFirma,
  d: DependenciasRuta,
): Promise<Response> {
  const { entorno } = d;
  if (!entorno || !entorno.habilitado) return VACIA();
  if (!verificarFirma(cuerpo, cabeceras, entorno.webhookSecret, (d.reloj ?? Date.now)())) {
    return new Response(null, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(cuerpo));
  } catch {
    // Firmado por Zernio pero ilegible: reintentarlo no lo arregla.
    console.error("[bot] webhook con firma válida y JSON ilegible");
    return VACIA();
  }
  const eventos = leerEventos(payload, entorno.accountId);
  if (eventos.length > 0) {
    const procesar = d.procesar ?? procesarEvento;
    d.programar(() => procesarEnOrden(eventos, entorno, d, procesar));
  }
  return VACIA();
}

/**
 * Opciones de una llamada a Claude según lo que queda de la invocación: el
 * tope por intento, y un reintento solo si caben tres topes (dos intentos más
 * la espera que pida la API con retry-after). null: no hay tiempo.
 */
export function plazoLlamada(restanteMs: number): { timeout: number; maxRetries: number } | null {
  if (restanteMs < MINIMO_LLAMADA_MS) return null;
  return {
    timeout: Math.min(PLAZO_LLAMADA_MS, restanteMs),
    maxRetries: restanteMs >= 3 * PLAZO_LLAMADA_MS ? 1 : 0,
  };
}

class PlazoAgotado extends Error {
  override name = "plazo_agotado";
}

/**
 * El mismo cliente, pero cada llamada lleva el tiempo que queda hasta `vence`.
 * Un turno con varias rondas de herramientas, tres turnos y varios eventos en
 * un POST no pueden pasarse del maxDuration: si la función muere, el candado
 * de contestar queda tomado hasta que vence. Sin tiempo, la llamada falla sin
 * salir, responderTurno lo toma como error de la API y el chat pasa a Byron.
 */
export function clienteConPlazo(
  real: ClienteClaude,
  vence: number,
  ahora: () => number = Date.now,
): ClienteClaude {
  const crear = real.beta.messages.create.bind(real.beta.messages) as (
    params: unknown,
    opciones?: object,
  ) => Promise<unknown>;
  const create = (params: unknown, opciones?: object) => {
    const plazo = plazoLlamada(vence - ahora());
    if (!plazo) return Promise.reject(new PlazoAgotado("sin tiempo para llamar a Claude"));
    return crear(params, { ...opciones, ...plazo });
  };
  return { beta: { messages: { create } } } as unknown as ClienteClaude;
}

/** Hasta cuándo se puede llamar a Claude en una invocación que empezó en `inicio`. */
export function venceClaude(inicio: number): number {
  return inicio + DURACION_MAXIMA_S * 1000 - RESERVA_FINAL_MS;
}
