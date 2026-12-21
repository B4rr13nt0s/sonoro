// Lectura del webhook de Zernio (API v2; spec
// docs/superpowers/specs/2026-12-21-bot-zernio-design.md § Firma y § Lectura de
// eventos). Módulo puro: verifica la firma Standard Webhooks y convierte el
// evento de Zernio en un EventoWhatsApp; qué hacer con él lo deciden las piezas
// siguientes. Nada de esto lanza excepciones.

import { createHmac, timingSafeEqual } from "node:crypto";

import { esBsuid, soloDigitos } from "./config.ts";

export type ClaseNoTexto =
  "audio" | "imagen" | "video" | "documento" | "ubicacion" | "sticker" | "otro";

/**
 * `numero` identifica el chat: el número del cliente o, si no lo comparte
 * (clientes con nombre de usuario), su BSUID. `bsuid` va solo cuando llegaron
 * los dos: con él se encuentra un chat que empezó sin número. `conversacion` es
 * el id de conversación de Zernio, por el que se le contesta.
 */
interface Cliente {
  numero: string;
  bsuid?: string;
  conversacion?: string;
}

export type EventoWhatsApp = Cliente &
  (
    | { tipo: "texto"; id: string; texto: string; ts: number }
    | { tipo: "no_texto"; id: string; clase: ClaseNoTexto; ts: number }
    | { tipo: "eco"; id: string; texto: string | null; ts: number }
  );

/** Las cabeceras `webhook-id`, `webhook-timestamp` y `webhook-signature`, tal como llegaron. */
export interface CabecerasFirma {
  id: string | null;
  timestamp: string | null;
  firma: string | null;
}

/** Cuánto puede alejarse `webhook-timestamp` de la hora actual, en los dos sentidos. */
export const TOLERANCIA_FIRMA_S = 300;

const PREFIJO_SECRETO = "whsec_";
const VERSION_FIRMA = "v1,";

/**
 * Firma v1 de Standard Webhooks: `v1,` + base64(HMAC-SHA256(llave,
 * `{id}.{timestamp}.{cuerpo}`)), con la llave decodificada de base64 de lo que
 * va después de `whsec_`. `firma` puede traer varias separadas por espacio y
 * basta con una. `cuerpo` son los bytes tal como llegaron; un texto se firma
 * en UTF-8. Fuera de TOLERANCIA_FIRMA_S respecto de `ahoraMs` → false, para
 * que un evento capturado no se pueda reenviar después.
 */
export function verificarFirma(
  cuerpo: string | Uint8Array,
  cabeceras: CabecerasFirma,
  secreto: string,
  ahoraMs: number,
): boolean {
  try {
    if (typeof secreto !== "string" || !secreto.startsWith(PREFIJO_SECRETO)) return false;
    const llave = Buffer.from(secreto.slice(PREFIJO_SECRETO.length), "base64");
    if (llave.length === 0) return false;

    const { id, timestamp, firma } = cabeceras;
    if (typeof id !== "string" || id === "") return false;
    if (typeof timestamp !== "string" || !/^\d+$/.test(timestamp)) return false;
    if (typeof firma !== "string" || firma === "") return false;
    // Sin hora válida no hay frescura que comprobar: se cierra.
    if (!Number.isFinite(ahoraMs)) return false;
    if (Math.abs(ahoraMs / 1000 - Number(timestamp)) > TOLERANCIA_FIRMA_S) return false;

    const bytes = typeof cuerpo === "string" ? Buffer.from(cuerpo, "utf8") : cuerpo;
    const esperado = createHmac("sha256", llave)
      .update(`${id}.${timestamp}.`, "utf8")
      .update(bytes)
      .digest();

    let valida = false;
    for (const parte of firma.split(" ")) {
      if (!parte.startsWith(VERSION_FIRMA)) continue;
      const recibido = Buffer.from(parte.slice(VERSION_FIRMA.length), "base64");
      // Sin cortar el ciclo: el tiempo no dice cuál de las firmas coincidió.
      if (recibido.length === esperado.length && timingSafeEqual(recibido, esperado)) {
        valida = true;
      }
    }
    return valida;
  } catch {
    return false;
  }
}

/** `attachments[].type` de Zernio → clase del evento. */
const CLASES: Record<string, ClaseNoTexto> = {
  image: "imagen",
  video: "video",
  file: "documento",
  sticker: "sticker",
  audio: "audio",
};

type Obj = Record<string, unknown>;

/** Cada variante del evento sin lo que leerEventos agrega al final (Omit sobre la unión la aplastaría). */
type SinComunes<E> = E extends unknown ? Omit<E, "id" | "ts" | "conversacion"> : never;
type Leido = SinComunes<EventoWhatsApp>;

function esObjeto(x: unknown): x is Obj {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function texto(x: unknown): string | null {
  return typeof x === "string" ? x : null;
}

/** La primera fecha ISO 8601 legible, en milisegundos; si ninguna lo es, la hora actual. */
function aMs(...fechas: unknown[]): number {
  for (const x of fechas) {
    const n = typeof x === "string" ? Date.parse(x) : NaN;
    if (Number.isFinite(n) && n > 0) return n;
  }
  return Date.now();
}

/**
 * Teléfono y BSUID del cliente entre los identificadores que trae el evento,
 * por orden de preferencia: la clave del chat es el teléfono y, si no hay, el
 * BSUID. Sin ninguno de los dos, null.
 */
function leerCliente(...ids: unknown[]): Cliente | null {
  const textos = ids.map(texto).filter((id) => id !== null);
  const bsuid = textos.find(esBsuid);
  const telefono = textos.find((id) => /^\+?\d{8,15}$/.test(id));
  if (telefono === undefined) return bsuid === undefined ? null : { numero: bsuid };
  const numero = soloDigitos(telefono);
  return bsuid === undefined ? { numero } : { numero, bsuid };
}

/** `metadata` va en `data`; el del mensaje solo aparece si se pide. Se mira en los dos. */
function marca(data: Obj, m: Obj, campo: string): unknown {
  const fuera = esObjeto(data.metadata) ? data.metadata[campo] : undefined;
  if (fuera !== undefined) return fuera;
  return esObjeto(m.metadata) ? m.metadata[campo] : undefined;
}

function leerRecibido(m: Obj, participante: unknown): Leido | null {
  const cliente = leerCliente(m.senderPhoneNumber, participante, m.senderId);
  if (cliente === null) {
    console.warn("[bot] message.received de Zernio ilegible: sin cliente");
    return null;
  }

  const adjuntos = Array.isArray(m.attachments) ? m.attachments : [];
  if (adjuntos.length > 0) {
    const primero: unknown = adjuntos[0];
    const tipo = esObjeto(primero) ? texto(primero.type) : null;
    const clase = tipo !== null && Object.hasOwn(CLASES, tipo) ? CLASES[tipo] : "otro";
    return { tipo: "no_texto", ...cliente, clase };
  }
  const cuerpo = texto(m.message);
  if (cuerpo !== null && cuerpo !== "") return { tipo: "texto", ...cliente, texto: cuerpo };
  // Con retención cero el webhook es la única copia del texto: si tampoco
  // viene aquí, el bot no puede contestar y hay que saberlo.
  if (m.contentNotRetained === true) {
    console.warn("[bot] message.received de Zernio sin texto: contentNotRetained");
  }
  return { tipo: "no_texto", ...cliente, clase: "otro" };
}

/**
 * `message.sent`: lo que salió del número. `sentVia: "api"` es una respuesta
 * del bot y se descarta (la huella de wa:enviando queda como segunda línea).
 * `null` es lo que no salió por Zernio —en este número, lo escrito desde la app
 * de WhatsApp Business— y `human`, lo escrito en el panel de Zernio: los dos
 * son un eco y le pasan el chat a Byron. v2 no trae el `source` de v1, así que
 * una respuesta automática de la app o la IA de Meta también cuenta como eco:
 * el bot se calla, que es el lado seguro. Lo demás (difusiones, flujos) se
 * descarta con una línea en el log.
 */
function leerEnviado(data: Obj, m: Obj, participante: unknown): Leido | null {
  const sentVia = texto(m.sentVia);
  if (sentVia === "api") return null;
  if (sentVia !== null && sentVia !== "human") {
    console.warn(`[bot] envío ajeno al bot en el número: sentVia=${sentVia}`);
    return null;
  }

  // Nunca senderId: en un envío es el número de Sonoro.
  const cliente = leerCliente(participante);
  if (cliente === null) {
    console.warn("[bot] message.sent de Zernio ilegible: sin cliente");
    return null;
  }

  const cuerpo = texto(m.message);
  const sinTexto = cuerpo === null || cuerpo === "" || marca(data, m, "unsupported") != null;
  return { tipo: "eco", ...cliente, texto: sinTexto ? null : cuerpo };
}

/**
 * Un POST de Zernio trae UN evento: la lista tiene cero o un elemento (así
 * procesarEnOrden no cambia). Solo entran `message.received` y `message.sent`
 * de WhatsApp y de la cuenta `accountId`.
 *
 * El formato es el v2 (`payloadVersion: 2`), el de los webhooks creados con
 * `POST /v2/webhooks`: esquemas `MessageReceivedWebhook` y `MessageSentWebhook`
 * de zernio.com/openapi-v2.json. Las páginas docs.zernio.com/webhooks/inbox/*
 * describen el v1 (`event`, `message`, `account`), que es otro. Un evento de
 * más de 10,000 caracteres llega con `dataTruncated`: solo ids, sin texto ni
 * `platform`.
 */
export function leerEventos(payload: unknown, accountId: string): EventoWhatsApp[] {
  try {
    if (!esObjeto(payload)) return [];
    const evento = texto(payload.type);
    if (evento === null) {
      console.warn("[bot] evento de Zernio sin el formato v2 (falta type)");
      return [];
    }
    if (evento !== "message.received" && evento !== "message.sent") return [];
    // La muestra de POST /v2/webhooks/{id}/tests: datos inventados.
    if (payload.test === true) return [];

    const data = payload.data;
    const m = esObjeto(data) ? data.object : null;
    if (!esObjeto(data) || !esObjeto(m)) {
      console.warn(`[bot] ${evento} de Zernio ilegible: sin data.object`);
      return [];
    }
    if (accountId === "" || m.accountId !== accountId) return [];
    if (m.platform !== "whatsapp" && payload.dataTruncated !== true) return [];
    // La conversación la controla otra app.
    if (marca(data, m, "standby") === true) return [];

    const id = texto(m.id) || texto(payload.id);
    if (!id) return [];

    const conversacion = esObjeto(data.conversation) ? data.conversation : {};
    const participante = conversacion.participantId;
    const leido =
      evento === "message.received"
        ? leerRecibido(m, participante)
        : leerEnviado(data, m, participante);
    if (leido === null) return [];
    const idConversacion = texto(m.conversationId) || texto(conversacion.id);
    return [
      {
        ...leido,
        id,
        ...(idConversacion ? { conversacion: idConversacion } : {}),
        ts: aMs(m.sentAt, m.createdAt, payload.createdAt),
      } as EventoWhatsApp,
    ];
  } catch {
    // Un payload raro nunca debe tumbar el webhook.
    return [];
  }
}
