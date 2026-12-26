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
import { esBsuid, type EntornoBot } from "./config.ts";
import type { ChatConByron, EntradaHistorial } from "./almacen.ts";
import type { RespuestaDescartada } from "./dueno.ts";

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

/**
 * Si el bot contesta de verdad. La pausa del panel es solo una de las razones
 * para que no: apagado (`WHATSAPP_BOT_ENABLED`) o sin las variables de Zernio, el
 * webhook no procesa nada, y con la lista de prueba solo atiende a esos números.
 */
export type SituacionBot =
  "sin_configurar" | "apagado" | "sin_almacen" | "pausado" | "sin_claude" | "prueba" | "encendido";

/** `almacen`: Redis contestó. `claude`: está ANTHROPIC_API_KEY. */
export function situacionDelBot(
  entorno: EntornoBot | null,
  { almacen, claude, pausado }: { almacen: boolean; claude: boolean; pausado: boolean },
): SituacionBot {
  if (!entorno) return "sin_configurar";
  if (!entorno.habilitado) return "apagado";
  if (!almacen) return "sin_almacen";
  if (pausado) return "pausado";
  if (!claude) return "sin_claude";
  return entorno.numerosPrueba ? "prueba" : "encendido";
}

/** El estado del bot como se lee en el panel: el título y lo que significa. */
export const TEXTO_SITUACION: Readonly<Record<SituacionBot, { titulo: string; detalle: string }>> =
  {
    sin_configurar: {
      titulo: "sin configurar",
      detalle:
        "Faltan variables de Zernio (ZERNIO_API_KEY, ZERNIO_ACCOUNT_ID o ZERNIO_WEBHOOK_SECRET): el bot no contesta ningún chat.",
    },
    apagado: {
      titulo: "apagado",
      detalle: "WHATSAPP_BOT_ENABLED no es «true»: el bot no contesta ningún chat.",
    },
    sin_almacen: {
      titulo: "sin almacén",
      detalle:
        "No hay conexión con el almacén de chats (Upstash): mientras siga así, el bot no contesta ningún chat.",
    },
    sin_claude: {
      titulo: "sin clave de Claude",
      detalle:
        "Falta ANTHROPIC_API_KEY: el bot no puede contestar y cada chat que recibe pasa a ti sin aviso.",
    },
    pausado: {
      titulo: "pausado",
      detalle: "Ningún chat recibe respuesta del bot hasta que lo reanudes.",
    },
    prueba: {
      titulo: "encendido, solo números de prueba",
      detalle:
        "Solo contesta a los números de WHATSAPP_BOT_NUMEROS_PRUEBA: los demás chats los contestas tú y no salen aquí.",
    },
    encendido: {
      titulo: "encendido",
      detalle: "Con el bot pausado ningún chat se contesta: todos quedan contigo.",
    },
  };

/** Lo que dice la lista cuando ningún chat está con Byron. */
export function textoSinChats(situacion: SituacionBot): string {
  switch (situacion) {
    case "encendido":
      return "Ningún chat está contigo: el bot los atiende todos.";
    case "prueba":
      return "Ningún chat de prueba está contigo. Los demás no los ve el bot: los contestas tú.";
    case "pausado":
      return "Ningún chat está marcado como tuyo, pero el bot está en pausa: los contestas todos tú.";
    case "sin_claude":
    case "sin_almacen":
    case "apagado":
    case "sin_configurar":
      return "Ningún chat está marcado como tuyo, pero el bot no está funcionando: los contestas todos tú.";
  }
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
  /** La respuesta que la revisión no dejó enviar, y qué le vio. */
  descartada: RespuestaDescartada | null;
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
      descartada: c.estado.descartada
        ? {
            texto: enmascarar(c.estado.descartada.texto),
            porque: enmascarar(c.estado.descartada.porque),
          }
        : null,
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
