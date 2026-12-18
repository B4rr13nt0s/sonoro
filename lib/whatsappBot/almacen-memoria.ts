// Almacén en memoria para pruebas: misma semántica que Upstash. Vencen el
// candado (`ms`) y, como con `pxat`, la clave ENTERA del historial
// (`vencimientoHistorial`) y la del resumen (`vencimientoChat`), con el reloj
// `ahora` que se inyecta; además el historial se filtra al leer, como allá.
// `marcarVisto` es un conjunto sin vida.
//
// Como en producción (una instancia del almacén por invocación, un solo Redis
// detrás), varias instancias pueden compartir los candados y los datos
// (`DatosMemoria`); cada una recuerda solo sus propios tokens de candado.

import { randomUUID } from "node:crypto";

import {
  recortarHistorial,
  vencimientoChat,
  vencimientoHistorial,
  type Almacen,
  type ChatConByron,
  type EntradaHistorial,
} from "./almacen.ts";
import { configValida, type ConfigBot } from "./config.ts";
import type { EstadoChat } from "./dueno.ts";

export type CandadosMemoria = Map<string, { token: string; vence: number }>;

/** Lo que en producción vive en Redis, salvo los candados. */
export interface DatosMemoria {
  vistos: Set<string>;
  chats: Map<string, EstadoChat>;
  /** Cuándo vence el resumen de cada chat (ms desde la época). */
  venceChat: Map<string, number>;
  historiales: Map<string, EntradaHistorial[]>;
  /** Cuándo vence la clave del historial de cada chat. */
  venceHist: Map<string, number>;
  conByron: Set<string>;
  pausa: boolean;
  config: ConfigBot | null;
}

export function crearDatosMemoria(): DatosMemoria {
  return {
    vistos: new Set(),
    chats: new Map(),
    venceChat: new Map(),
    historiales: new Map(),
    venceHist: new Map(),
    conByron: new Set(),
    pausa: false,
    config: null,
  };
}

/**
 * `candados` se puede compartir entre dos almacenes para simular dos turnos
 * (dos instancias) que pelean por el mismo candado: cada instancia recuerda
 * su propio token, como en Upstash.
 */
export function crearAlmacenMemoria(
  candados: CandadosMemoria = new Map(),
  datos: DatosMemoria = crearDatosMemoria(),
  ahora: () => number = Date.now,
): Almacen {
  const { vistos, chats, historiales, conByron, venceChat, venceHist } = datos;
  const historialVigente = (numero: string) => {
    const vence = venceHist.get(numero);
    if (vence !== undefined && vence <= ahora()) {
      historiales.delete(numero);
      venceHist.delete(numero);
    }
    return recortarHistorial(historiales.get(numero) ?? [], ahora());
  };
  const chatVigente = (numero: string): EstadoChat | undefined => {
    const vence = venceChat.get(numero);
    if (vence !== undefined && vence <= ahora()) {
      chats.delete(numero);
      venceChat.delete(numero);
    }
    return chats.get(numero);
  };
  // Token de este almacén por número: mismo contrato que el candado de Upstash.
  const mios = new Map<string, string>();

  return {
    async marcarVisto(id) {
      if (vistos.has(id)) return false;
      vistos.add(id);
      return true;
    },
    async tomarCandado(numero, ms) {
      const actual = candados.get(numero);
      if (actual && actual.vence > Date.now()) return false;
      const token = randomUUID();
      candados.set(numero, { token, vence: Date.now() + ms });
      mios.set(numero, token);
      return true;
    },
    async soltarCandado(numero) {
      const token = mios.get(numero);
      mios.delete(numero);
      // Solo suelta si el candado sigue siendo el que este turno tomó.
      if (token && candados.get(numero)?.token === token) candados.delete(numero);
    },
    async leerChat(numero) {
      const c = chatVigente(numero);
      return c ? structuredClone(c) : null;
    },
    async guardarChat(numero, estado, ultimoMensaje) {
      const vence = vencimientoChat(historialVigente(numero), ultimoMensaje ?? null);
      // Sin mensaje: como `keepTtl` + `xx`, no crea la clave ni mueve su vencimiento.
      if (vence === null && !chatVigente(numero)) return;
      chats.set(numero, structuredClone(estado));
      if (vence !== null) venceChat.set(numero, vence);
      if (estado.dueno === "byron") conByron.add(numero);
      else conByron.delete(numero);
    },
    async leerHistorial(numero) {
      return structuredClone(historialVigente(numero));
    },
    async guardarHistorial(numero, entradas) {
      const recortado = recortarHistorial(structuredClone(entradas), ahora());
      const vence = vencimientoHistorial(recortado);
      if (vence === null) {
        historiales.delete(numero);
        venceHist.delete(numero);
        return;
      }
      historiales.set(numero, recortado);
      venceHist.set(numero, vence);
      // PEXPIREAT del resumen: el mismo ancla; sin clave no hace nada.
      if (chatVigente(numero)) venceChat.set(numero, vence);
    },
    async chatsConByron() {
      const salida: ChatConByron[] = [];
      for (const numero of [...conByron]) {
        const estado = chatVigente(numero);
        if (!estado || estado.dueno !== "byron") {
          conByron.delete(numero);
          continue;
        }
        const hist = historialVigente(numero);
        salida.push({
          numero,
          estado: structuredClone(estado),
          ultimo: hist.length ? structuredClone(hist[hist.length - 1]) : null,
        });
      }
      return salida;
    },
    async leerPausa() {
      return datos.pausa;
    },
    async ponerPausa(valor) {
      datos.pausa = valor;
    },
    async leerConfig() {
      return configValida(structuredClone(datos.config));
    },
    async guardarConfig(c) {
      datos.config = structuredClone(c);
    },
  };
}
