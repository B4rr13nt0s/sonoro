// Almacén en memoria para pruebas: misma semántica que Upstash, sin
// vencimientos salvo `marcarVisto` (que es un conjunto).

import {
  recortarHistorial,
  type Almacen,
  type ChatConByron,
  type EntradaHistorial,
} from "./almacen.ts";
import { configValida, type ConfigBot } from "./config.ts";
import type { EstadoChat } from "./dueno.ts";

export function crearAlmacenMemoria(): Almacen {
  const vistos = new Set<string>();
  const candados = new Set<string>();
  const chats = new Map<string, EstadoChat>();
  const historiales = new Map<string, EntradaHistorial[]>();
  const conByron = new Set<string>();
  let pausa = false;
  let config: ConfigBot | null = null;

  return {
    async marcarVisto(id) {
      if (vistos.has(id)) return false;
      vistos.add(id);
      return true;
    },
    async tomarCandado(numero) {
      if (candados.has(numero)) return false;
      candados.add(numero);
      return true;
    },
    async soltarCandado(numero) {
      candados.delete(numero);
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
      return pausa;
    },
    async ponerPausa(valor) {
      pausa = valor;
    },
    async leerConfig() {
      return configValida(structuredClone(config));
    },
    async guardarConfig(c) {
      config = structuredClone(c);
    },
  };
}
