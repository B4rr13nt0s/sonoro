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

/** `sentAt` (ISO 8601) → milisegundos; si no se puede leer, la hora actual. */
function aMs(x: unknown): number {
  const n = typeof x === "string" ? Date.parse(x) : NaN;
  return Number.isFinite(n) && n > 0 ? n : Date.now();
}

/** Teléfono (E.164 o dígitos) y BSUID → Cliente; sin ninguno de los dos, null. */
function leerCliente(telefono: unknown, usuario: unknown): Cliente | null {
  const numero = soloDigitos(texto(telefono) ?? "");
  const id = texto(usuario);
  const bsuid = id !== null && esBsuid(id) ? id : null;
  if (numero === "") return bsuid === null ? null : { numero: bsuid };
  return bsuid === null ? { numero } : { numero, bsuid };
}

/** Un identificador que puede ser BSUID o teléfono (`sender.id`, `participantId`). */
function leerIdentificador(x: unknown): string | null {
  const id = texto(x);
  if (id === null) return null;
  if (esBsuid(id)) return id;
  const numero = soloDigitos(id);
  return numero === "" ? null : numero;
}

/** `metadata` puede venir en el mensaje o al lado; se mira en los dos. */
function marca(payload: Obj, m: Obj, campo: string): unknown {
  const dentro = esObjeto(m.metadata) ? m.metadata[campo] : undefined;
  if (dentro !== undefined) return dentro;
  return esObjeto(payload.metadata) ? payload.metadata[campo] : undefined;
}

function leerRecibido(m: Obj): Leido | null {
  const sender = esObjeto(m.sender) ? m.sender : {};
  const bsuid = texto(sender.businessScopedUserId) ?? texto(sender.id);
  const cliente = leerCliente(sender.phoneNumber, bsuid);
  if (cliente === null) return null;

  const adjuntos = Array.isArray(m.attachments) ? m.attachments : [];
  if (adjuntos.length > 0) {
    const primero: unknown = adjuntos[0];
    const tipo = esObjeto(primero) ? texto(primero.type) : null;
    const clase = tipo !== null && Object.hasOwn(CLASES, tipo) ? CLASES[tipo] : "otro";
    return { tipo: "no_texto", ...cliente, clase };
  }
  const cuerpo = texto(m.text);
  if (cuerpo !== null && cuerpo !== "") return { tipo: "texto", ...cliente, texto: cuerpo };
  return { tipo: "no_texto", ...cliente, clase: "otro" };
}

/**
 * `message.sent`: lo que salió del número. `sentVia: "api"` es una respuesta
 * del bot y se descarta (la huella de wa:enviando queda como segunda línea).
 * Escrito desde la app (`whatsapp_business_app`) o desde el panel de Zernio
 * (`sentVia: "human"`) es un eco: le pasa el chat a Byron. Lo demás se descarta
 * con una línea en el log: algo que no es el bot está contestando en el número.
 */
function leerEnviado(payload: Obj, m: Obj): Leido | null {
  const source = texto(m.source);
  const sentVia = texto(m.sentVia);
  if (sentVia === "api") return null;
  if (source !== "whatsapp_business_app" && sentVia !== "human") {
    console.warn(
      `[bot] envío ajeno al bot en el número: source=${source ?? "null"} sentVia=${sentVia ?? "null"}`,
    );
    return null;
  }

  const conversacion = esObjeto(payload.conversation) ? payload.conversation : {};
  const numero = leerIdentificador(conversacion.participantId);
  if (numero === null) return null;
  // Por si la conversación trae también el BSUID del cliente (campo sin
  // confirmar en la documentación de Zernio).
  const otro = texto(conversacion.businessScopedUserId);
  const bsuid = otro !== null && esBsuid(otro) && otro !== numero ? otro : null;
  const cliente: Cliente = bsuid !== null && !esBsuid(numero) ? { numero, bsuid } : { numero };

  const cuerpo = texto(m.text);
  const sinTexto = cuerpo === null || cuerpo === "" || marca(payload, m, "unsupported") != null;
  return { tipo: "eco", ...cliente, texto: sinTexto ? null : cuerpo };
}

/**
 * Un POST de Zernio trae UN evento: la lista tiene cero o un elemento (así
 * procesarEnOrden no cambia). Solo entran `message.received` y `message.sent`
 * de WhatsApp y de la cuenta `accountId`.
 */
export function leerEventos(payload: unknown, accountId: string): EventoWhatsApp[] {
  try {
    if (!esObjeto(payload)) return [];
    const evento = texto(payload.event);
    if (evento !== "message.received" && evento !== "message.sent") return [];
    const m = payload.message;
    if (!esObjeto(m) || m.platform !== "whatsapp") return [];
    const cuenta = esObjeto(payload.account) ? texto(payload.account.accountId) : null;
    if (cuenta === null || cuenta === "" || cuenta !== accountId) return [];
    // La conversación la controla otra app.
    if (marca(payload, m, "standby") === true) return [];

    const id = texto(m.platformMessageId) || texto(payload.id);
    if (!id) return [];

    const leido = evento === "message.received" ? leerRecibido(m) : leerEnviado(payload, m);
    if (leido === null) return [];
    const conversacion = texto(m.conversationId);
    return [
      {
        ...leido,
        id,
        ...(conversacion ? { conversacion } : {}),
        ts: aMs(m.sentAt),
      } as EventoWhatsApp,
    ];
  } catch {
    // Un payload raro nunca debe tumbar el webhook.
    return [];
  }
}
