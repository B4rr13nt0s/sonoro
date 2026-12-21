// Envío de texto por la API v2 de Zernio, con `fetch`. Las credenciales llegan
// en `EntornoBot`; nada se escribe en el código. Ni la clave, ni el texto, ni el
// número entran a un mensaje de error o al log.

import { randomUUID } from "node:crypto";

import { esBsuid, type EntornoBot } from "./config.ts";

export const API_ZERNIO = "https://api.zernio.com/v2";

const TIEMPO_LIMITE_MS = 10_000;

/** Últimos 4 dígitos, para el log: nunca el número completo. */
export function numeroOculto(numero: string): string {
  return `…${numero.slice(-4)}`;
}

/**
 * Envía un texto. Con `conversacion` va por `conversationId`; sin ella, por
 * `accountId` + `to` si `numero` es un teléfono. Con un BSUID sin conversación
 * no hay a dónde enviar: lanza un Error con `name` «sin_conversacion», sin
 * llamar a `fetch`. Lanza si Zernio no responde 2xx. Devuelve `messageId`, o
 * null si la respuesta no lo trae. `linkPreview` se deja en su defecto (true).
 */
export async function enviarTexto(
  destino: { numero: string; conversacion?: string },
  texto: string,
  entorno: EntornoBot,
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

  const respuesta = await fetch(`${API_ZERNIO}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${entorno.apiKey}`,
      "Content-Type": "application/json",
      "Idempotency-Key": randomUUID(),
    },
    body: JSON.stringify(cuerpoEnvio),
    signal: AbortSignal.timeout(TIEMPO_LIMITE_MS),
  });

  let cuerpo: unknown = null;
  try {
    cuerpo = await respuesta.json();
  } catch {
    // Sin JSON: se decide por el estado.
  }

  if (!respuesta.ok) {
    // El código y el tipo de error ayudan a diagnosticar y no traen datos del cliente.
    const error = (cuerpo as { error?: { code?: unknown; type?: unknown } } | null)?.error;
    const codigo =
      typeof error?.code === "number" || typeof error?.code === "string"
        ? ` código=${String(error.code).slice(0, 60)}`
        : "";
    const tipo = typeof error?.type === "string" ? ` tipo=${error.type.slice(0, 60)}` : "";
    throw new Error(`Zernio respondió ${respuesta.status} al enviar${codigo}${tipo}`);
  }

  const id = (cuerpo as { messageId?: unknown } | null)?.messageId;
  return typeof id === "string" && id !== "" ? id : null;
}
