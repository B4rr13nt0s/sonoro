// Almacén del bot: estado de cada chat, historial, repetidos, candados, pausa
// global y configuración. El resto del bot solo habla con `Almacen`; esta
// versión guarda en Upstash Redis y `almacen-memoria.ts` sirve para pruebas.

import { Redis } from "@upstash/redis";

import { configValida, type ConfigBot } from "./config.ts";
import type { EstadoChat } from "./dueno.ts";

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

/** Forma mínima de un EstadoChat leído de un almacén que no controlamos. */
export function estadoChatValido(valor: unknown): EstadoChat | null {
  if (typeof valor !== "object" || valor === null) return null;
  const v = valor as Record<string, unknown>;
  if (v.dueno !== "bot" && v.dueno !== "byron") return null;
  if (v.motivo !== null && typeof v.motivo !== "string") return null;
  if (typeof v.desde !== "number" || typeof v.dia !== "string") return null;
  if (typeof v.respuestasHoy !== "number") return null;
  if (!Array.isArray(v.precios) || !v.precios.every((p) => typeof p === "number")) return null;
  return {
    dueno: v.dueno,
    motivo: v.motivo,
    desde: v.desde,
    dia: v.dia,
    respuestasHoy: v.respuestasHoy,
    precios: v.precios,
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

export function crearAlmacenUpstash(): Almacen {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) {
    throw new Error(
      "Falta la conexión a Upstash Redis: defina KV_REST_API_URL y KV_REST_API_TOKEN (o UPSTASH_REDIS_REST_URL y UPSTASH_REDIS_REST_TOKEN).",
    );
  }
  const redis = new Redis({ url, token });

  return {
    async marcarVisto(id) {
      const r = await redis.set(kVisto(id), 1, { nx: true, ex: VIDA_VISTO_S });
      return r === "OK";
    },
    async tomarCandado(numero, ms) {
      const r = await redis.set(kCandado(numero), 1, { nx: true, px: ms });
      return r === "OK";
    },
    async soltarCandado(numero) {
      await redis.del(kCandado(numero));
    },
    async leerChat(numero) {
      return estadoChatValido(await redis.get(kChat(numero)));
    },
    async guardarChat(numero, estado) {
      await redis.set(kChat(numero), estado, { ex: VIDA_CHAT_S });
      if (estado.dueno === "byron") await redis.sadd(K_BYRON, numero);
      else await redis.srem(K_BYRON, numero);
    },
    async leerHistorial(numero) {
      return historialValido(await redis.get(kHist(numero)));
    },
    async guardarHistorial(numero, entradas) {
      await redis.set(kHist(numero), recortarHistorial(entradas, Date.now()), { ex: VIDA_HIST_S });
    },
    async chatsConByron() {
      const numeros = await redis.smembers(K_BYRON);
      const salida: ChatConByron[] = [];
      for (const numero of numeros) {
        const estado = estadoChatValido(await redis.get(kChat(numero)));
        if (!estado || estado.dueno !== "byron") {
          // El chat venció o ya no es de Byron: se limpia el índice.
          await redis.srem(K_BYRON, numero);
          continue;
        }
        const hist = historialValido(await redis.get(kHist(numero)));
        salida.push({ numero, estado, ultimo: hist.length ? hist[hist.length - 1] : null });
      }
      return salida;
    },
    async leerPausa() {
      const v: unknown = await redis.get(K_PAUSA);
      return v === true || v === "1" || v === 1;
    },
    async ponerPausa(valor) {
      // Sin vencimiento. Se guarda como "1"; apagada se borra la clave.
      if (valor) await redis.set(K_PAUSA, "1");
      else await redis.del(K_PAUSA);
    },
    async leerConfig() {
      return configValida(await redis.get(K_CONFIG));
    },
    async guardarConfig(config) {
      await redis.set(K_CONFIG, config);
    },
  };
}
