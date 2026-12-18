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
export const VIDA_HISTORIAL_MS = 30 * DIA_MS;
export const MAX_HISTORIAL = 30;
const VIDA_CHAT_S = 90 * 24 * 60 * 60;
const VIDA_HIST_S = 30 * 24 * 60 * 60;
const VIDA_VISTO_S = 24 * 60 * 60;

/** Quita lo de más de 30 días y deja los últimos 30 mensajes. Puro. */
export function recortarHistorial(entradas: EntradaHistorial[], ahora: number): EntradaHistorial[] {
  const vigentes = entradas.filter((e) => ahora - e.ts <= VIDA_HISTORIAL_MS);
  return vigentes.slice(-MAX_HISTORIAL);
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

const kChat = (n: string) => `wa:chat:${n}`;
const kHist = (n: string) => `wa:hist:${n}`;
const kVisto = (id: string) => `wa:visto:${id}`;
const kCandado = (n: string) => `wa:candado:${n}`;
const K_PAUSA = "wa:pausa";
const K_CONFIG = "wa:config";
const K_BYRON = "wa:byron";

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

export function crearAlmacenUpstash(): Almacen {
  const { url, token } = conexionUpstash(process.env);
  if (!url || !token) {
    throw new Error(
      "Falta la conexión a Upstash Redis: defina KV_REST_API_URL y KV_REST_API_TOKEN (o UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN).",
    );
  }
  // Sin deserialización automática: con ella, un miembro de set de solo dígitos
  // ("50252955555") volvería como número y no como texto. Todo valor se
  // serializa y se lee a mano, y la forma se valida al leer.
  const redis = new Redis({ url, token, automaticDeserialization: false });

  const leerJson = async (clave: string): Promise<unknown> => {
    const crudo: unknown = await redis.get(clave);
    if (typeof crudo !== "string") return null;
    try {
      return JSON.parse(crudo);
    } catch {
      return null;
    }
  };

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
      // Una transacción: el estado y el índice de Byron no pueden quedar a medias.
      const tx = redis.multi();
      tx.set(kChat(numero), JSON.stringify(estado), { ex: VIDA_CHAT_S });
      if (estado.dueno === "byron") tx.sadd(K_BYRON, numero);
      else tx.srem(K_BYRON, numero);
      await tx.exec();
    },
    async leerHistorial(numero) {
      return historialValido(await leerJson(kHist(numero)));
    },
    async guardarHistorial(numero, entradas) {
      const recortado = recortarHistorial(entradas, Date.now());
      await redis.set(kHist(numero), JSON.stringify(recortado), { ex: VIDA_HIST_S });
    },
    async chatsConByron() {
      const numeros = (await redis.smembers(K_BYRON)).map(String);
      const salida: ChatConByron[] = [];
      for (const numero of numeros) {
        const estado = estadoChatValido(await leerJson(kChat(numero)));
        if (!estado || estado.dueno !== "byron") {
          // El chat venció o ya no es de Byron: se limpia el índice.
          await redis.srem(K_BYRON, numero);
          continue;
        }
        const hist = historialValido(await leerJson(kHist(numero)));
        salida.push({ numero, estado, ultimo: hist.length ? hist[hist.length - 1] : null });
      }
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
