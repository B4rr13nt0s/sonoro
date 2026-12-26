// Quién tiene cada chat: el bot o Byron. Funciones puras, sin I/O: quien las
// llama guarda el estado y ejecuta la acción (spec § Quién tiene el chat).

import { esPedidoDelCarrito } from "./textos.ts";
import type { EventoWhatsApp } from "./webhook.ts";

export const TOPE_DIARIO = 50;
/** El motivo con que un chat pasa a Byron al llegar al tope del día (aquí y en procesar.ts). */
export const MOTIVO_TOPE = `Llegó al tope de ${TOPE_DIARIO} respuestas del día`;
/** Siguió escribiendo mientras el bot contestaba y se acabaron las vueltas (procesar.ts). */
export const MOTIVO_SIN_VUELTAS = "Escribió varios mensajes seguidos y falta contestarle";
/** Zernio no confirmó la respuesta del bot: quizá no llegó (procesar.ts). */
export const MOTIVO_ENVIO_INCIERTO = "No se confirmó si le llegó la última respuesta del bot";
/** Zernio rechazó o no pudo mandar la respuesta: el cliente no recibió nada (procesar.ts). */
export const MOTIVO_ENVIO_FALLIDO = "No se pudo enviar la respuesta del bot: falta contestarle";
/** Tope de cada lista de precios guardada con el chat (se quedan los más nuevos). */
export const MAX_PRECIOS = 200;

/** Una respuesta que la revisión no dejó enviar y qué le vio, para leerla en /admin/bot. */
export interface RespuestaDescartada {
  texto: string;
  porque: string;
}

/**
 * Los precios que el bot puede escribir, en arreglos (se guardan en JSON con
 * el chat): `productos` son precios de producto (los únicos que se suman),
 * `otros` cuotas, precios antes y topes. Vive aquí y no en agente.ts para que
 * almacen.ts lo valide sin importar el agente.
 */
export interface PreciosDelChat {
  productos: number[];
  otros: number[];
}

export interface EstadoChat {
  dueno: "bot" | "byron";
  motivo: string | null;
  /** Milisegundos desde la época en que el chat tomó su dueño actual. */
  desde: number;
  /** Día de Guatemala (YYYY-MM-DD) al que se refiere `respuestasHoy`. */
  dia: string;
  respuestasHoy: number;
  precios: PreciosDelChat;
  /** Id de la conversación de Zernio, el último que trajo un evento: el envío lo usa. */
  conversacion?: string;
  /** La respuesta que la revisión no dejó enviar, hasta que el chat vuelve al bot. */
  descartada?: RespuestaDescartada;
  /** Cuándo se devolvió el chat al bot por última vez, en milisegundos. */
  devueltoEn?: number;
}

export type Accion = "contestar" | "traspasar" | "nada";

const FORMATO_DIA = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Guatemala",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Día calendario en Guatemala, `YYYY-MM-DD`. */
export function diaGuatemala(ahora: Date): string {
  return FORMATO_DIA.format(ahora);
}

const MOTIVO_NO_TEXTO: Record<Extract<EventoWhatsApp, { tipo: "no_texto" }>["clase"], string> = {
  audio: "Mandó un audio",
  imagen: "Mandó una foto",
  video: "Mandó un video",
  documento: "Mandó un documento",
  ubicacion: "Mandó una ubicación",
  sticker: "Mandó un sticker",
  otro: "Mandó un mensaje que no es texto",
};

export const MOTIVO_FOTO_PEDIDA = "Instalación: mandó la foto que pidió el bot";

function nuevo(ahora: Date): EstadoChat {
  return {
    dueno: "bot",
    motivo: null,
    desde: ahora.getTime(),
    dia: diaGuatemala(ahora),
    respuestasHoy: 0,
    precios: { productos: [], otros: [] },
  };
}

function copiaPrecios(p: PreciosDelChat): PreciosDelChat {
  return { productos: [...p.productos], otros: [...p.otros] };
}

/** Une dos listas sin repetidos; un precio repetido cuenta como nuevo. Máximo MAX_PRECIOS. */
function unir(previos: number[], nuevos: number[]): number[] {
  const nuevosSet = new Set(nuevos);
  const unidos = [...previos.filter((p) => !nuevosSet.has(p)), ...new Set(nuevos)];
  return unidos.slice(-MAX_PRECIOS);
}

/** Suma a los precios del chat los de un turno, con los más nuevos al final. Puro. */
export function sumarPrecios(previos: PreciosDelChat, nuevos: PreciosDelChat): PreciosDelChat {
  return {
    productos: unir(previos.productos, nuevos.productos),
    otros: unir(previos.otros, nuevos.otros),
  };
}

/** Copia del estado con el conteo del día reiniciado si el día cambió. */
function alDia(estado: EstadoChat, ahora: Date): EstadoChat {
  const dia = diaGuatemala(ahora);
  const precios = copiaPrecios(estado.precios);
  return dia === estado.dia
    ? { ...estado, precios }
    : { ...estado, precios, dia, respuestasHoy: 0 };
}

export function pasarAByron(estado: EstadoChat, motivo: string, ahora: Date): EstadoChat {
  return { ...alDia(estado, ahora), dueno: "byron", motivo, desde: ahora.getTime() };
}

export function contarRespuesta(estado: EstadoChat, ahora: Date): EstadoChat {
  const e = alDia(estado, ahora);
  return { ...e, respuestasHoy: e.respuestasHoy + 1 };
}

/**
 * `fotoPedida`: lo último que escribió el bot pide una foto (la de una
 * instalación). El bot no ve las fotos: la que llega es para Byron, y solo en
 * ese caso el cliente recibe la frase de espera.
 */
export function aplicarEvento(
  estado: EstadoChat | null,
  evento: EventoWhatsApp | { tipo: "devolver" },
  ahora: Date,
  fotoPedida = false,
): { estado: EstadoChat; accion: Accion } {
  const actual = alDia(estado ?? nuevo(ahora), ahora);

  // El tope del día vuelve a empezar: con el conteo en 50, el primer mensaje
  // del cliente le devolvía el chat a Byron.
  if (evento.tipo === "devolver") {
    const sigue = { ...actual };
    delete sigue.descartada;
    return {
      estado: {
        ...sigue,
        dueno: "bot",
        motivo: null,
        desde: ahora.getTime(),
        devueltoEn: ahora.getTime(),
        respuestasHoy: 0,
      },
      accion: "nada",
    };
  }

  // Con Byron, nada cambia: no hay retorno automático.
  if (actual.dueno === "byron") return { estado: actual, accion: "nada" };

  if (evento.tipo === "eco") {
    // Un mensaje de Byron anterior a «Devolver al bot» que llega tarde no le
    // quita al bot el chat que Byron ya devolvió.
    if (actual.devueltoEn !== undefined && evento.ts <= actual.devueltoEn) {
      return { estado: actual, accion: "nada" };
    }
    return { estado: pasarAByron(actual, "Byron escribió en el chat", ahora), accion: "nada" };
  }
  if (evento.tipo === "no_texto") {
    if (evento.clase === "imagen" && fotoPedida) {
      return { estado: pasarAByron(actual, MOTIVO_FOTO_PEDIDA, ahora), accion: "traspasar" };
    }
    const motivo = MOTIVO_NO_TEXTO[evento.clase];
    return { estado: pasarAByron(actual, motivo, ahora), accion: "nada" };
  }

  const pedido = esPedidoDelCarrito(evento.texto);
  if (pedido) {
    const motivo = pedido.ref ? `Pedido del carrito ${pedido.ref}` : "Pedido del carrito";
    return { estado: pasarAByron(actual, motivo, ahora), accion: "traspasar" };
  }
  if (actual.respuestasHoy >= TOPE_DIARIO) {
    return {
      estado: pasarAByron(actual, MOTIVO_TOPE, ahora),
      accion: "traspasar",
    };
  }
  return { estado: actual, accion: "contestar" };
}
