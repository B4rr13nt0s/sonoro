// Envío de texto por la WhatsApp Cloud API (Graph API de Meta), con `fetch`.
// Las credenciales llegan en `EntornoBot`; nada se escribe en el código. Ni el
// token, ni el texto, ni el número entran a un mensaje de error o al log.

import { esBsuid, type EntornoBot } from "./config.ts";

/**
 * Versión de la Graph API. v27.0 es «la última versión» según el registro de
 * cambios de Meta (https://developers.facebook.com/docs/graph-api/changelog),
 * leído el 17 de diciembre de 2026: salió el 4 de noviembre de 2026.
 */
export const GRAPH_VERSION = "v27.0";

const TIEMPO_LIMITE_MS = 10_000;

/** Últimos 4 dígitos, para el log: nunca el número completo. */
export function numeroOculto(numero: string): string {
  return `…${numero.slice(-4)}`;
}

/**
 * Envía un texto a un número o a un BSUID (que va en `recipient`, sin `to`:
 * si van los dos, Meta usa `to`). Devuelve el id del mensaje que asigna Meta (`messages[0].id`)
 * o null si la respuesta no lo trae. Lanza si Meta no responde 2xx.
 */
export async function enviarTexto(
  numero: string,
  texto: string,
  entorno: EntornoBot,
): Promise<string | null> {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${entorno.phoneNumberId}/messages`;
  const respuesta = await fetch(url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${entorno.accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      ...(esBsuid(numero) ? { recipient_type: "individual", recipient: numero } : { to: numero }),
      type: "text",
      text: { body: texto, preview_url: true },
    }),
    signal: AbortSignal.timeout(TIEMPO_LIMITE_MS),
  });

  let cuerpo: unknown = null;
  try {
    cuerpo = await respuesta.json();
  } catch {
    // Sin JSON: se decide por el estado.
  }

  if (!respuesta.ok) {
    // El código de error de Meta ayuda a diagnosticar y no trae datos del cliente.
    const error = (cuerpo as { error?: { code?: unknown; type?: unknown } } | null)?.error;
    const codigo = typeof error?.code === "number" ? ` código=${error.code}` : "";
    const tipo = typeof error?.type === "string" ? ` tipo=${error.type.slice(0, 60)}` : "";
    throw new Error(`Meta respondió ${respuesta.status} al enviar${codigo}${tipo}`);
  }

  const mensajes = (cuerpo as { messages?: unknown } | null)?.messages;
  const id = Array.isArray(mensajes) ? (mensajes[0] as { id?: unknown } | undefined)?.id : null;
  return typeof id === "string" && id !== "" ? id : null;
}
