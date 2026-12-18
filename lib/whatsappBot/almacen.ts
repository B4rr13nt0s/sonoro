// Almacén del bot: estado de cada chat, historial, repetidos, candados, pausa
// global y configuración. El resto del bot solo habla con `Almacen`; esta
// versión guarda en Upstash Redis y `almacen-memoria.ts` sirve para pruebas.

import { randomUUID } from "node:crypto";

import { Redis } from "@upstash/redis";

import { configValida, type ConfigBot } from "./config.ts";
import type { EstadoChat, PreciosDelChat } from "./dueno.ts";

export interface EntradaHistorial {
  autor: "cliente" | "bot" | "byron";
  texto: string;
  ts: number;
  respondida?: boolean;
}

export interface ChatConByron {
  numero: string;
  estado: EstadoChat;
  ultimo: EntradaHistorial | null;
}

export interface Almacen {
  /** true la primera vez que se ve este id de mensaje; false si ya se vio. */
  marcarVisto(id: string): Promise<boolean>;
  /** true si tomó el candado del turno de ese número; false si ya estaba tomado. */
  tomarCandado(numero: string, ms: number): Promise<boolean>;
  soltarCandado(numero: string): Promise<void>;
  leerChat(numero: string): Promise<EstadoChat | null>;
  guardarChat(numero: string, estado: EstadoChat): Promise<void>;
  leerHistorial(numero: string): Promise<EntradaHistorial[]>;
  guardarHistorial(numero: string, entradas: EntradaHistorial[]): Promise<void>;
  chatsConByron(): Promise<ChatConByron[]>;
  leerPausa(): Promise<boolean>;
  ponerPausa(valor: boolean): Promise<void>;
  leerConfig(): Promise<ConfigBot | null>;
  guardarConfig(config: ConfigBot): Promise<void>;
}

const DIA_MS = 24 * 60 * 60 * 1000;
// Lo que promete /legal/privacidad (diciembre de 2026): ningún mensaje se
// guarda ni se lee con más de 30 días, y el resumen del chat (dueño, motivo,
// precios ya dados) se borra 30 días después del último mensaje.
export const VIDA_HISTORIAL_MS = 30 * DIA_MS;
export const VIDA_CHAT_MS = 30 * DIA_MS;
export const MAX_HISTORIAL = 30;
const VIDA_VISTO_S = 24 * 60 * 60;

/** Quita lo de más de 30 días y deja los últimos 30 mensajes. Puro. */
export function recortarHistorial(entradas: EntradaHistorial[], ahora: number): EntradaHistorial[] {
  const vigentes = entradas.filter((e) => ahora - e.ts <= VIDA_HISTORIAL_MS);
  return vigentes.slice(-MAX_HISTORIAL);
}

/**
 * Cuándo vence la clave del historial: cuando su mensaje MÁS VIEJO cumple 30
 * días. Con una vida contada desde la escritura, un mensaje del día 0
 * reescrito el día 29 viviría hasta el día 59. Costo asumido: la conversación
 * entera se va ese día, también lo reciente, salvo que se escriba antes (y
 * entonces lo viejo ya salió). null: no hay nada que guardar. Puro.
 */
export function vencimientoHistorial(entradas: readonly EntradaHistorial[]): number | null {
  if (entradas.length === 0) return null;
  return Math.min(...entradas.map((e) => e.ts)) + VIDA_HISTORIAL_MS;
}

/**
 * Cuándo vence el resumen del chat: 30 días después del último MENSAJE (no de
 * la última escritura: «Devolver al bot» no lo alarga). Sin mensajes
 * guardados, 30 días desde ahora. Al vencer, un chat que tenía Byron vuelve
 * solo al bot. Puro.
 */
export function vencimientoChat(historial: readonly EntradaHistorial[], ahora: number): number {
  if (historial.length === 0) return ahora + VIDA_CHAT_MS;
  return Math.max(...historial.map((e) => e.ts)) + VIDA_CHAT_MS;
}

function listaDeNumeros(x: unknown): number[] | null {
  return Array.isArray(x) && x.every((p) => typeof p === "number" && Number.isFinite(p))
    ? [...x]
    : null;
}

// Un estado guardado con la forma vieja (`precios: number[]`) no pasa: se lee como null.
function preciosValidos(x: unknown): PreciosDelChat | null {
  if (typeof x !== "object" || x === null || Array.isArray(x)) return null;
  const r = x as Record<string, unknown>;
  const productos = listaDeNumeros(r.productos);
  const otros = listaDeNumeros(r.otros);
  return productos && otros ? { productos, otros } : null;
}

/** Forma mínima de un EstadoChat leído de un almacén que no controlamos. */
export function estadoChatValido(valor: unknown): EstadoChat | null {
  if (typeof valor !== "object" || valor === null) return null;
  const v = valor as Record<string, unknown>;
  if (v.dueno !== "bot" && v.dueno !== "byron") return null;
  if (v.motivo !== null && typeof v.motivo !== "string") return null;
  if (typeof v.desde !== "number" || typeof v.dia !== "string") return null;
  if (typeof v.respuestasHoy !== "number") return null;
  const precios = preciosValidos(v.precios);
  if (!precios) return null;
  return {
    dueno: v.dueno,
    motivo: v.motivo,
    desde: v.desde,
    dia: v.dia,
    respuestasHoy: v.respuestasHoy,
    precios,
  };
}

export function historialValido(valor: unknown): EntradaHistorial[] {
  if (!Array.isArray(valor)) return [];
  const salida: EntradaHistorial[] = [];
  for (const e of valor) {
    if (typeof e !== "object" || e === null) continue;
    const r = e as Record<string, unknown>;
    if (r.autor !== "cliente" && r.autor !== "bot" && r.autor !== "byron") continue;
    if (typeof r.texto !== "string" || typeof r.ts !== "number") continue;
    const entrada: EntradaHistorial = { autor: r.autor, texto: r.texto, ts: r.ts };
    if (typeof r.respondida === "boolean") entrada.respondida = r.respondida;
    salida.push(entrada);
  }
  return salida;
}

const kChat = (n: string) => `${PREFIJO_CHAT}${n}`;
const kHist = (n: string) => `wa:hist:${n}`;
const kVisto = (id: string) => `wa:visto:${id}`;
const kCandado = (n: string) => `wa:candado:${n}`;
const K_PAUSA = "wa:pausa";
const K_CONFIG = "wa:config";
// Sin índice de chats con Byron (hasta diciembre de 2026 había un set,
// `wa:byron`): un miembro de un set no vence, y el número quedaba ahí después
// de los 30 días que promete /legal/privacidad. /bot recorre `wa:chat:*`.
const PREFIJO_CHAT = "wa:chat:";

function conexionUpstash(env: Record<string, string | undefined>) {
  return {
    url: env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL,
    token: env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN,
  };
}

/** true si el entorno trae la conexión a Upstash (si no, `crearAlmacenUpstash` lanza). */
export function hayConexionUpstash(env: Record<string, string | undefined>): boolean {
  const { url, token } = conexionUpstash(env);
  return Boolean(url && token);
}

export function crearAlmacenUpstash(ahora: () => number = Date.now): Almacen {
  const { url, token } = conexionUpstash(process.env);
  if (!url || !token) {
    throw new Error(
      "Falta la conexión a Upstash Redis: defina KV_REST_API_URL y KV_REST_API_TOKEN (o UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN).",
    );
  }
  // Sin deserialización automática: con ella, un valor de solo dígitos
  // ("50252955555") volvería como número y no como texto. Todo valor se
  // serializa y se lee a mano, y la forma se valida al leer.
  const redis = new Redis({ url, token, automaticDeserialization: false });

  // El historial se filtra también al leer: lo de más de 30 días no se usa
  // aunque la clave todavía exista.
  const leerVigente = async (numero: string): Promise<EntradaHistorial[]> =>
    recortarHistorial(historialValido(await leerJson(kHist(numero))), ahora());

  async function leerJson(clave: string): Promise<unknown> {
    const crudo: unknown = await redis.get(clave);
    if (typeof crudo !== "string") return null;
    try {
      return JSON.parse(crudo);
    } catch {
      return null;
    }
  }

  // Este turno es dueño de su candado solo mientras el valor guardado sea su token.
  const tokens = new Map<string, string>();
  const SOLTAR =
    'if redis.call("get", KEYS[1]) == ARGV[1] then return redis.call("del", KEYS[1]) else return 0 end';

  return {
    async marcarVisto(id) {
      const r = await redis.set(kVisto(id), "1", { nx: true, ex: VIDA_VISTO_S });
      return r === "OK";
    },
    async tomarCandado(numero, ms) {
      const token = randomUUID();
      const r = await redis.set(kCandado(numero), token, { nx: true, px: ms });
      if (r !== "OK") return false;
      tokens.set(numero, token);
      return true;
    },
    async soltarCandado(numero) {
      const token = tokens.get(numero);
      tokens.delete(numero);
      if (!token) return;
      // Compara y borra de una vez: si el candado venció y otro turno tomó uno
      // nuevo, no se toca.
      await redis.eval(SOLTAR, [kCandado(numero)], [token]);
    },
    async leerChat(numero) {
      return estadoChatValido(await leerJson(kChat(numero)));
    },
    async guardarChat(numero, estado) {
      const vence = vencimientoChat(await leerVigente(numero), ahora());
      await redis.set(kChat(numero), JSON.stringify(estado), { pxat: vence });
    },
    async leerHistorial(numero) {
      return leerVigente(numero);
    },
    async guardarHistorial(numero, entradas) {
      const momento = ahora();
      const recortado = recortarHistorial(entradas, momento);
      const vence = vencimientoHistorial(recortado);
      if (vence === null) {
        await redis.del(kHist(numero));
        return;
      }
      // El resumen del chat sigue al último mensaje (si la clave no existe, no hace nada).
      const tx = redis.multi();
      tx.set(kHist(numero), JSON.stringify(recortado), { pxat: vence });
      tx.pexpireat(kChat(numero), vencimientoChat(recortado, momento));
      await tx.exec();
    },
    async chatsConByron() {
      const salida: ChatConByron[] = [];
      // SCAN puede devolver una clave más de una vez.
      const vistas = new Set<string>();
      let cursor = "0";
      do {
        const [siguiente, claves] = await redis.scan(cursor, {
          match: `${PREFIJO_CHAT}*`,
          count: 200,
        });
        cursor = String(siguiente);
        for (const clave of claves) {
          if (vistas.has(clave)) continue;
          vistas.add(clave);
          const estado = estadoChatValido(await leerJson(clave));
          if (!estado || estado.dueno !== "byron") continue;
          const numero = clave.slice(PREFIJO_CHAT.length);
          const hist = await leerVigente(numero);
          salida.push({ numero, estado, ultimo: hist.length ? hist[hist.length - 1] : null });
        }
      } while (cursor !== "0");
      return salida;
    },
    async leerPausa() {
      return (await redis.get(K_PAUSA)) === "1";
    },
    async ponerPausa(valor) {
      // Sin vencimiento. Se guarda como "1"; apagada se borra la clave.
      if (valor) await redis.set(K_PAUSA, "1");
      else await redis.del(K_PAUSA);
    },
    async leerConfig() {
      return configValida(await leerJson(K_CONFIG));
    },
    async guardarConfig(config) {
      await redis.set(K_CONFIG, JSON.stringify(config));
    },
  };
}
