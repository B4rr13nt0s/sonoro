// Envío de texto por la API v2 de Zernio, con `fetch`. Las credenciales llegan
// en `EntornoBot`; nada se escribe en el código. Ni la clave, ni el texto, ni el
// número entran a un mensaje de error o al log.

import { randomUUID } from "node:crypto";

import { esBsuid, type EntornoBot } from "./config.ts";

export const API_ZERNIO = "https://api.zernio.com/v2";

const TIEMPO_LIMITE_MS = 10_000;
/**
 * Intentos de un mismo envío. Van con la MISMA `Idempotency-Key`: Zernio
 * devuelve el primer resultado en vez de enviar otra vez («a retry with the
 * same key returns the first result», zernio.com/openapi-v2.json).
 */
const INTENTOS = 3;
const PAUSA_ENTRE_INTENTOS_MS = 1000;
/** Tope de lo que se respeta de un `Retry-After`: la función tiene un plazo. */
const PAUSA_MAXIMA_MS = 5000;

/** `name` del error de un envío que quizá sí llegó: no hay que repetirlo. */
export const ENVIO_INCIERTO = "envio_incierto";

function envioIncierto(detalle: string): Error {
  const error = new Error(`Zernio no confirmó el envío (${detalle})`);
  error.name = ENVIO_INCIERTO;
  return error;
}

/** Últimos 4 dígitos, para el log: nunca el número completo. */
export function numeroOculto(numero: string): string {
  return `…${numero.slice(-4)}`;
}

type CuerpoDeError = { error?: { code?: unknown; type?: unknown } };

/** Fallas pasajeras en las que Zernio no llegó a mandar nada: demasiadas peticiones, o caído. */
const SIN_ENVIAR = new Set([429, 503]);

/** Cuánto esperar antes del intento siguiente: cada vez más, o lo que pida Zernio. */
function pausaDe(respuesta: Response | null, intento: number, pausaMs: number): number {
  const pedida = Number(respuesta?.headers.get("retry-after") ?? NaN) * 1000;
  return pedida > 0 ? Math.min(pedida, PAUSA_MAXIMA_MS) : pausaMs * intento;
}

/**
 * ¿La respuesta deja en duda si el mensaje salió? Un 500 o un 502, un 504
 * (WhatsApp no contestó a tiempo) o un 409 porque el primer intento sigue en curso.
 */
function quizaSalio(estado: number, cuerpo: unknown): boolean {
  if (estado === 500 || estado === 502 || estado === 504) return true;
  return estado === 409 && (cuerpo as CuerpoDeError | null)?.error?.code === "idempotency_conflict";
}

/**
 * Envía un texto. Con `conversacion` va por `conversationId`; sin ella, por
 * `accountId` + `to` si `numero` es un teléfono. Con un BSUID sin conversación
 * no hay a dónde enviar: lanza un Error con `name` «sin_conversacion», sin
 * llamar a `fetch`. Lanza si Zernio no responde 2xx; una falla pasajera o un
 * plazo vencido se reintentan y, si no queda claro que no salió, lanza con
 * `name` ENVIO_INCIERTO. Devuelve `messageId`, o
 * null si la respuesta no lo trae. `linkPreview` se deja en su defecto (true).
 */
export async function enviarTexto(
  destino: { numero: string; conversacion?: string },
  texto: string,
  entorno: EntornoBot,
  pausaMs = PAUSA_ENTRE_INTENTOS_MS,
): Promise<string | null> {
  let cuerpoEnvio: Record<string, string>;
  if (destino.conversacion) {
    cuerpoEnvio = { conversationId: destino.conversacion, message: texto };
  } else if (esBsuid(destino.numero)) {
    const error = new Error("No hay conversación de Zernio para un cliente sin número visible");
    error.name = "sin_conversacion";
    throw error;
  } else {
    cuerpoEnvio = { accountId: entorno.accountId, to: destino.numero, message: texto };
  }

  const clave = randomUUID();
  let respuesta: Response | null = null;
  let cuerpo: unknown = null;
  let duda = "";
  // Un intento en duda y otro rechazado con 429: el primero pudo haber salido.
  let algunaDuda = "";
  for (let intento = 1; ; intento += 1) {
    cuerpo = null;
    try {
      respuesta = await fetch(`${API_ZERNIO}/messages`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${entorno.apiKey}`,
          "Content-Type": "application/json",
          "Idempotency-Key": clave,
        },
        body: JSON.stringify(cuerpoEnvio),
        signal: AbortSignal.timeout(TIEMPO_LIMITE_MS),
      });
      try {
        cuerpo = await respuesta.json();
      } catch {
        // Sin JSON: se decide por el estado.
      }
      duda = quizaSalio(respuesta.status, cuerpo) ? `estado ${respuesta.status}` : "";
    } catch (error) {
      // Se venció el plazo o se cortó la conexión: pudo haber salido.
      respuesta = null;
      duda = error instanceof Error ? error.name : "error desconocido";
    }
    algunaDuda = duda || algunaDuda;
    if (!duda && !SIN_ENVIAR.has(respuesta?.status ?? 0)) break;
    if (intento >= INTENTOS) break;
    const pausa = pausaDe(respuesta, intento, pausaMs);
    await new Promise((seguir) => setTimeout(seguir, pausa));
  }

  if (!respuesta?.ok) {
    if (algunaDuda) throw envioIncierto(algunaDuda);
    // El código y el tipo de error ayudan a diagnosticar y no traen datos del cliente.
    const error = (cuerpo as CuerpoDeError | null)?.error;
    const codigo =
      typeof error?.code === "number" || typeof error?.code === "string"
        ? ` código=${String(error.code).slice(0, 60)}`
        : "";
    const tipo = typeof error?.type === "string" ? ` tipo=${error.type.slice(0, 60)}` : "";
    throw new Error(`Zernio respondió ${respuesta?.status} al enviar${codigo}${tipo}`);
  }

  const id = (cuerpo as { messageId?: unknown } | null)?.messageId;
  return typeof id === "string" && id !== "" ? id : null;
}
