// Cómo se muestra un chat en /admin/bot sin enseñar el número (spec § Página privada
// `/admin/bot`). Aparte de panel.ts a propósito: lo importa la prueba de Flight
// (panel-flight.test.ts) con la condición `react-server`, donde nada puede
// arrastrar el carrito (lib/cart usa createContext, que ahí no existe), así
// que este archivo no importa dueno.ts ni procesar.ts.
//
// El número de teléfono nunca llega al navegador: cada chat viaja como
// `idDeChat`, un HMAC del número con la contraseña de /admin/bot, y el servidor lo
// vuelve a su número buscando entre los chats que hoy tiene Byron
// (`buscarNumeroDeChat`, panel.ts).

import { createHmac } from "node:crypto";

import { enmascarar } from "../chat/enmascarar.ts";
import { esBsuid } from "./config.ts";
import type { ChatConByron, EntradaHistorial } from "./almacen.ts";

/**
 * `+502 •••• 1234`; de otro país, solo `•••• 1234` (ni el código). Un cliente
 * con nombre de usuario cuyo número Meta no comparte: «Número oculto •••• 1918».
 */
export function numeroEnmascarado(numero: string): string {
  const ultimos = numero.slice(-4);
  if (esBsuid(numero)) return `Número oculto •••• ${ultimos}`;
  return numero.startsWith("502") ? `+502 •••• ${ultimos}` : `•••• ${ultimos}`;
}

/**
 * El título de la lista, con el número de SONORO (público, no el de un
 * cliente) en su forma local: «Chats del 5295-5555». Sin número, «Chats».
 */
export function tituloChats(numeroSonoro: string): string {
  const local = /^(?:502)?(\d{4})(\d{4})$/.exec(numeroSonoro.replace(/\D/g, ""));
  if (local) return `Chats del ${local[1]}-${local[2]}`;
  return numeroSonoro ? `Chats del ${numeroSonoro}` : "Chats";
}

/** Lo que dice la lista cuando ningún chat está con Byron. */
export function textoSinChats(pausado: boolean): string {
  return pausado
    ? "Ningún chat está marcado como tuyo, pero el bot está en pausa: los contestas todos tú."
    : "Ningún chat está contigo: el bot los atiende todos.";
}

// El mismo día calendario que `diaGuatemala` (dueno.ts), sin importarlo.
const FORMATO_DIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Guatemala",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const diaGt = (momento: Date) => FORMATO_DIA.format(momento);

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
  const dia = diaGt(momento);
  if (dia === diaGt(ahora)) return `hoy ${hora}`;
  // Guatemala no cambia de horario: restar un día de milisegundos da el día anterior.
  if (dia === diaGt(new Date(ahora.getTime() - DIA_MS))) return `ayer ${hora}`;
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

/**
 * Una fila de la lista de /admin/bot, ya lista para mostrar. NO lleva el número
 * completo en ningún campo: todo lo que recibe un componente termina en el
 * payload de React que va en el HTML (props, keys y argumentos ligados con
 * `.bind`), así que la página le pasa a la lista solo esto. `id` es la key y
 * lo que se liga a «Devolver al bot».
 */
export interface FilaChat {
  id: string;
  /** Enmascarado: `+502 •••• 1234`. */
  numero: string;
  desde: string;
  motivo: string | null;
  ultimo: string | null;
}

/** Los chats de Byron como filas, del más reciente al más viejo. */
export function filasDelPanel(
  chats: readonly ChatConByron[],
  secreto: string,
  ahora: Date,
): FilaChat[] {
  return [...chats]
    .sort((a, b) => b.estado.desde - a.estado.desde)
    .map((c) => ({
      id: idDeChat(c.numero, secreto),
      numero: numeroEnmascarado(c.numero),
      desde: desdeLegible(c.estado.desde, ahora),
      // El motivo puede venir del modelo y repetir un teléfono que escribió el cliente.
      motivo: c.estado.motivo === null ? null : enmascarar(c.estado.motivo),
      ultimo: ultimoMensajeLegible(c.ultimo),
    }));
}

// Lo que una acción de /admin/bot que no pudo terminar le dice a Byron. La acción
// redirige a `/admin/bot?aviso=<clave>` y la página muestra el texto de esta lista:
// lo que venga en la URL nunca se muestra tal cual.
const AVISOS: Record<string, string> = {
  "no-devuelto": "No se pudo devolver el chat al bot; recarga la página e intenta de nuevo.",
  almacen: "No se pudo hablar con el almacén del bot; intenta de nuevo en un momento.",
};

export type ClaveAviso = "no-devuelto" | "almacen";

export function avisoDelPanel(valor: unknown): string | null {
  return typeof valor === "string" && Object.hasOwn(AVISOS, valor) ? AVISOS[valor] : null;
}
