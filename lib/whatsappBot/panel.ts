// Lo que necesita la página privada /bot (spec § Página privada `/bot`), fuera
// de Next para probarlo con node --test: cómo se muestra un chat sin enseñar
// el número, el id opaco con que el formulario nombra un chat, y «Devolver al
// bot».
//
// El número de teléfono nunca llega al navegador, ni en un campo oculto: cada
// chat viaja como `idDeChat`, un HMAC del número con la contraseña de /bot, y
// el servidor lo vuelve a su número buscando entre los chats que hoy tiene
// Byron (`buscarNumeroDeChat`). Un id que no es de esos no devuelve nada.

import { createHmac, timingSafeEqual } from "node:crypto";

import { enmascarar } from "../chat/enmascarar.ts";
import type { Almacen, EntradaHistorial } from "./almacen.ts";
import { configValida, type ConfigBot } from "./config.ts";
import { aplicarEvento, diaGuatemala } from "./dueno.ts";
import { conCandadoDeEscritura } from "./procesar.ts";

/** `+502 •••• 1234`; de otro país, solo `•••• 1234` (ni el código). */
export function numeroEnmascarado(numero: string): string {
  const ultimos = numero.slice(-4);
  return numero.startsWith("502") ? `+502 •••• ${ultimos}` : `•••• ${ultimos}`;
}

/** Solo dígitos, de 8 a 15 (el largo máximo de un número E.164). */
export function numeroValido(numero: string): boolean {
  return /^\d{8,15}$/.test(numero);
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

// Partes numéricas, no texto armado por ICU: el nombre del mes y el formato de
// la hora varían entre versiones (CLAUDE.md § Formato de precio, mismo motivo).
const PARTES = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Guatemala",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const DIA_MS = 24 * 60 * 60 * 1000;

/** «hoy 10:42», «ayer 17:05» o «12 dic 09:13», en hora de Guatemala. */
export function desdeLegible(desde: number, ahora: Date): string {
  const momento = new Date(desde);
  const p = Object.fromEntries(PARTES.formatToParts(momento).map((x) => [x.type, x.value]));
  const hora = `${p.hour}:${p.minute}`;
  const dia = diaGuatemala(momento);
  if (dia === diaGuatemala(ahora)) return `hoy ${hora}`;
  // Guatemala no cambia de horario: restar un día de milisegundos da el día anterior.
  if (dia === diaGuatemala(new Date(ahora.getTime() - DIA_MS))) return `ayer ${hora}`;
  return `${Number(p.day)} ${MESES[Number(p.month) - 1]} ${hora}`;
}

const LARGO_ULTIMO = 140;

/** El último mensaje para la lista: sin teléfonos escritos y de una línea corta. */
export function ultimoMensajeLegible(entrada: EntradaHistorial | null): string | null {
  if (!entrada) return null;
  const texto = enmascarar(entrada.texto).replace(/\s+/g, " ").trim();
  return texto.length > LARGO_ULTIMO ? `${texto.slice(0, LARGO_ULTIMO).trimEnd()}…` : texto;
}

/** Id opaco de un chat para el formulario: 32 hex de un HMAC del número. */
export function idDeChat(numero: string, secreto: string): string {
  return createHmac("sha256", secreto).update(`bot-chat-v1.${numero}`).digest("hex").slice(0, 32);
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
