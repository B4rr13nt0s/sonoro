// Lo que necesitan las acciones de /admin/bot (spec § Página privada `/admin/bot`), fuera
// de Next para probarlo con node --test: volver un id opaco a su número,
// validar el formulario de configuración y «Devolver al bot». Cómo se muestra
// un chat vive en vistaPanel.ts (y se reexporta aquí).
//
// Un id que no es de un chat de Byron no devuelve nada (`buscarNumeroDeChat`).

import { timingSafeEqual } from "node:crypto";

import type { Almacen } from "./almacen.ts";
import { configValida, esBsuid, type ConfigBot } from "./config.ts";
import { aplicarEvento } from "./dueno.ts";
import { conCandadoDeEscritura } from "./procesar.ts";
import { idDeChat } from "./vistaPanel.ts";

export * from "./vistaPanel.ts";

/** Un número (de 8 a 15 dígitos, el máximo de E.164) o un BSUID. */
export function numeroValido(numero: string): boolean {
  return /^\d{8,15}$/.test(numero) || esBsuid(numero);
}

/** El número cuyo id es `id`, entre `numeros`; null si ninguno. */
export function buscarNumeroDeChat(
  numeros: readonly string[],
  id: string,
  secreto: string,
): string | null {
  if (!/^[0-9a-f]{32}$/.test(id)) return null;
  const buscado = Buffer.from(id, "hex");
  for (const numero of numeros) {
    if (timingSafeEqual(Buffer.from(idDeChat(numero, secreto), "hex"), buscado)) return numero;
  }
  return null;
}

/** Modelo y esfuerzo de un formulario, validados; null si no son de la lista. */
export function configDelFormulario(datos: { get(nombre: string): unknown }): ConfigBot | null {
  return configValida({ modelo: datos.get("modelo"), esfuerzo: datos.get("esfuerzo") });
}

export type ResultadoDevolver = "devuelto" | "no_es_de_byron" | "numero_invalido" | "sin_candado";

const esperarDeVerdad = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * «Devolver al bot» (spec § Quién tiene el chat): el chat vuelve al bot y todo
 * lo que el cliente escribió mientras lo tenía Byron queda como contestado,
 * para que el bot no lo conteste después como si estuviera pendiente. No le
 * envía NADA al cliente: el bot espera a que el cliente vuelva a escribir.
 *
 * Con el candado de escritura del chat, y releyendo adentro: un mensaje que
 * entra a la vez no se pierde ni se pisa.
 */
export async function devolverChat(
  almacen: Almacen,
  numero: string,
  ahora: Date,
  esperar: (ms: number) => Promise<void> = esperarDeVerdad,
): Promise<ResultadoDevolver> {
  if (!numeroValido(numero)) return "numero_invalido";
  let resultado: ResultadoDevolver = "no_es_de_byron";
  const escrito = await conCandadoDeEscritura(
    almacen,
    numero,
    esperar,
    "devolver al bot",
    async () => {
      const estado = await almacen.leerChat(numero);
      if (!estado || estado.dueno !== "byron") return;
      await almacen.guardarChat(numero, aplicarEvento(estado, { tipo: "devolver" }, ahora).estado);
      const historial = await almacen.leerHistorial(numero);
      await almacen.guardarHistorial(
        numero,
        historial.map((h) => (h.autor === "cliente" ? { ...h, respondida: true } : h)),
      );
      resultado = "devuelto";
    },
  );
  return escrito ? resultado : "sin_candado";
}
