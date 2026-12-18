// Almacén en memoria para pruebas: misma semántica que Upstash, sin
// vencimientos salvo el del candado (`ms`). `marcarVisto` es un conjunto sin vida.
//
// Como en producción (una instancia del almacén por invocación, un solo Redis
// detrás), varias instancias pueden compartir los candados y los datos
// (`DatosMemoria`); cada una recuerda solo sus propios tokens de candado.

import { randomUUID } from "node:crypto";

import {
  recortarHistorial,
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
  historiales: Map<string, EntradaHistorial[]>;
  conByron: Set<string>;
  pausa: boolean;
  config: ConfigBot | null;
}

export function crearDatosMemoria(): DatosMemoria {
  return {
    vistos: new Set(),
    chats: new Map(),
    historiales: new Map(),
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
): Almacen {
  const { vistos, chats, historiales, conByron } = datos;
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
      const c = chats.get(numero);
      return c ? structuredClone(c) : null;
    },
    async guardarChat(numero, estado) {
      chats.set(numero, structuredClone(estado));
      if (estado.dueno === "byron") conByron.add(numero);
      else conByron.delete(numero);
    },
    async leerHistorial(numero) {
      return structuredClone(historiales.get(numero) ?? []);
    },
    async guardarHistorial(numero, entradas) {
      historiales.set(numero, recortarHistorial(structuredClone(entradas), Date.now()));
    },
    async chatsConByron() {
      const salida: ChatConByron[] = [];
      for (const numero of [...conByron]) {
        const estado = chats.get(numero);
        if (!estado || estado.dueno !== "byron") {
          conByron.delete(numero);
          continue;
        }
        const hist = historiales.get(numero) ?? [];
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
