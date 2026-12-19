// Textos fijos del bot de WhatsApp y dos ayudas puras: el horario en palabras
// y el reconocimiento del pedido que arma el carrito del sitio.
import { PRIMERA_LINEA_PEDIDO } from "../whatsapp/message.ts";

/**
 * Lo que recibe el cliente cuando el chat pasa a Byron por cualquier razón que
 * no sea haber pedido una persona: le da tiempo a Byron de contestar, sin
 * anunciar un traslado (Byron, 18 de diciembre de 2026).
 */
export const FRASE_ESPERA = "Permítame un momento, por favor.";

/**
 * Frase de traspaso, palabra por palabra (decisión del negocio). Solo cuando el
 * cliente pidió hablar con una persona.
 */
export const FRASE_TRASPASO =
  "Lo traslado con mi superior para que continúe con usted por aquí. Le contestará en cuanto pueda.";

const DIAS: Record<string, { orden: number; nombre: string }> = {
  Mo: { orden: 0, nombre: "lunes" },
  Tu: { orden: 1, nombre: "martes" },
  We: { orden: 2, nombre: "miércoles" },
  Th: { orden: 3, nombre: "jueves" },
  Fr: { orden: 4, nombre: "viernes" },
  Sa: { orden: 5, nombre: "sábado" },
  Su: { orden: 6, nombre: "domingo" },
};

const GRUPO =
  /^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))?\s+(\d{2}):(\d{2})-(\d{2}):(\d{2})$/;

function hora(hh: string, mm: string): string {
  return `${Number(hh)}:${mm}`;
}

/**
 * `BUSINESS_OPENING_HOURS` (formato schema.org, `Mo-Fr 09:00-18:00,Sa 09:00-13:00`)
 * en palabras. Vacío o ilegible → null: el bot no inventa un horario.
 */
export function horarioLegible(openingHours: string | undefined): string | null {
  if (!openingHours || !openingHours.trim()) return null;
  const partes: string[] = [];
  for (const crudo of openingHours.split(",")) {
    const m = GRUPO.exec(crudo.trim());
    if (!m) return null;
    const [, d1, d2, h1, m1, h2, m2] = m;
    const dias = d2 ? `${DIAS[d1].nombre} a ${DIAS[d2].nombre}` : DIAS[d1].nombre;
    partes.push(`${dias} de ${hora(h1, m1)} a ${hora(h2, m2)}`);
  }
  const texto = partes.join("; ");
  return texto.charAt(0).toUpperCase() + texto.slice(1);
}

const LINEA_REF = /^Ref:\s*(SNR-[A-Z0-9]{5})\s*$/m;

/**
 * ¿El texto es el pedido que arma «Pedir por WhatsApp»? Empieza con la primera
 * línea de `buildOrderMessage`; el `ref` sale de la línea `Ref: SNR-XXXXX`.
 */
export function esPedidoDelCarrito(texto: string): { ref: string | null } | null {
  const limpio = texto.trim();
  if (!limpio.startsWith(PRIMERA_LINEA_PEDIDO)) return null;
  return { ref: LINEA_REF.exec(limpio)?.[1] ?? null };
}
