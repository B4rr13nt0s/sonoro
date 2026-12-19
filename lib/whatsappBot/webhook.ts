// Lectura del webhook de Meta (WhatsApp Cloud API). Módulo puro: verifica la
// firma y convierte el payload en eventos simples; qué hacer con cada uno lo
// deciden las piezas siguientes. Nada de esto lanza excepciones.

import { createHmac, timingSafeEqual } from "node:crypto";

import { esBsuid, soloDigitos } from "./config.ts";

export type ClaseNoTexto =
  "audio" | "imagen" | "video" | "documento" | "ubicacion" | "sticker" | "otro";

/**
 * `numero` identifica el chat: el número del cliente o, si Meta no lo comparte
 * (clientes con nombre de usuario), su BSUID. `bsuid` va solo cuando llegaron
 * los dos: con él se encuentra un chat que empezó sin número.
 */
interface Cliente {
  numero: string;
  bsuid?: string;
}

export type EventoWhatsApp = Cliente &
  (
    | { tipo: "texto"; id: string; texto: string; ts: number }
    | { tipo: "no_texto"; id: string; clase: ClaseNoTexto; ts: number }
    | { tipo: "eco"; id: string; texto: string | null; ts: number }
  );

/**
 * `firma` es la cabecera X-Hub-Signature-256 (`sha256=<hex>`). `cuerpo` son
 * los bytes tal como llegaron (la ruta los pasa así); un texto se firma en UTF-8.
 */
export function verificarFirma(
  cuerpo: string | Uint8Array,
  firma: string | null,
  appSecret: string,
): boolean {
  if (typeof appSecret !== "string" || appSecret === "") return false;
  if (typeof firma !== "string" || !firma.startsWith("sha256=")) return false;
  const hex = firma.slice("sha256=".length);
  if (!/^[0-9a-fA-F]{64}$/.test(hex)) return false;
  try {
    const esperado = createHmac("sha256", appSecret)
      .update(typeof cuerpo === "string" ? Buffer.from(cuerpo, "utf8") : cuerpo)
      .digest();
    const recibido = Buffer.from(hex, "hex");
    return recibido.length === esperado.length && timingSafeEqual(recibido, esperado);
  } catch {
    return false;
  }
}

const CLASES: Record<string, ClaseNoTexto> = {
  audio: "audio",
  image: "imagen",
  video: "video",
  document: "documento",
  location: "ubicacion",
  sticker: "sticker",
};

type Obj = Record<string, unknown>;

function esObjeto(x: unknown): x is Obj {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

function texto(x: unknown): string | null {
  return typeof x === "string" ? x : null;
}

/** `timestamp` de Meta: segundos unix como texto → milisegundos. */
function aMs(x: unknown): number {
  const n = (typeof x === "string" && x.trim() !== "") || typeof x === "number" ? Number(x) : NaN;
  return Number.isFinite(n) && n > 0 ? n * 1000 : Date.now();
}

function leerCliente(telefono: unknown, usuario: unknown): Cliente | null {
  const numero = soloDigitos(texto(telefono) ?? "");
  const id = texto(usuario);
  const bsuid = id !== null && esBsuid(id) ? id : null;
  if (numero === "") return bsuid === null ? null : { numero: bsuid };
  return bsuid === null ? { numero } : { numero, bsuid };
}

function leerMensaje(m: unknown): EventoWhatsApp | null {
  if (!esObjeto(m) || "group_id" in m) return null;
  const id = texto(m.id);
  const cliente = leerCliente(m.from, m.from_user_id);
  const tipo = texto(m.type);
  if (id === null || cliente === null || tipo === null) return null;
  const ts = aMs(m.timestamp);
  if (tipo === "reaction") return null;

  let cuerpo: string | null = null;
  if (tipo === "text") {
    cuerpo = esObjeto(m.text) ? texto(m.text.body) : null;
  } else if (tipo === "interactive") {
    const i = esObjeto(m.interactive) ? m.interactive : null;
    const r =
      i &&
      (esObjeto(i.button_reply) ? i.button_reply : esObjeto(i.list_reply) ? i.list_reply : null);
    cuerpo = r ? texto(r.title) : null;
  }
  if (cuerpo !== null) return { tipo: "texto", id, ...cliente, texto: cuerpo, ts };
  return { tipo: "no_texto", id, ...cliente, clase: CLASES[tipo] ?? "otro", ts };
}

// Ecos de coexistencia: el mensaje que el negocio escribió desde la app.
// `from` es el número del negocio y `to` el del cliente.
function leerEco(m: unknown): EventoWhatsApp | null {
  if (!esObjeto(m)) return null;
  const id = texto(m.id);
  const cliente = leerCliente(m.to, m.to_user_id);
  if (id === null || cliente === null) return null;
  const cuerpo = texto(m.type) === "text" && esObjeto(m.text) ? texto(m.text.body) : null;
  return { tipo: "eco", id, ...cliente, texto: cuerpo, ts: aMs(m.timestamp) };
}

export function leerEventos(payload: unknown): EventoWhatsApp[] {
  const eventos: EventoWhatsApp[] = [];
  try {
    if (!esObjeto(payload) || !Array.isArray(payload.entry)) return eventos;
    for (const entry of payload.entry) {
      if (!esObjeto(entry) || !Array.isArray(entry.changes)) continue;
      for (const change of entry.changes) {
        if (!esObjeto(change) || !esObjeto(change.value)) continue;
        const { field, value } = change;
        if (field === "messages" && Array.isArray(value.messages)) {
          for (const m of value.messages) {
            const e = leerMensaje(m);
            if (e) eventos.push(e);
          }
        } else if (field === "smb_message_echoes" && Array.isArray(value.message_echoes)) {
          for (const m of value.message_echoes) {
            const e = leerEco(m);
            if (e) eventos.push(e);
          }
        }
      }
    }
  } catch {
    // Un payload raro nunca debe tumbar el webhook.
  }
  return eventos;
}
