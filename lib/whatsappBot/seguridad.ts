// La regla exacta de montos (spec 2026-12-26-bot-sin-reglas-de-texto § Montos):
// antes de enviar, todo monto escrito con su moneda tiene que venir de una
// herramienta, ser una suma de precios escritos en el mismo mensaje, una cuota,
// o un monto que escribió una persona en el chat.
//
// Solo comprueba lo que es exacto. El sentido de la frase —una promesa, un
// descuento, un precio sin la «Q»— lo mira revision.ts con un modelo: leerlo
// aquí con expresiones y listas de palabras rechazaba respuestas correctas y
// dejaba pasar casi todas las indebidas. No volver a agregarlas.
//
// Puro: sin red ni disco.
import { UMBRAL_ENVIO_GRATIS_CENTS } from "../cart/envio.ts";
import { calcularCuotaCents, formatQ } from "../format/precio.ts";

export const LARGO_MAXIMO = 1500;

// «Q 1,234.56», «Q1234», «Q. 2,450», «GTQ 2,450» y «2,450 quetzales». El símbolo
// no puede venir pegado a otra letra: en «SQ 12"» no hay un precio.
const CIFRA = String.raw`(\d[\d,]*(?:\.\d+)?)`;
const PRECIO = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:gtq|q)\.?[^\S\n]*${CIFRA}` +
    String.raw`|(?<![\d.,])${CIFRA}[^\S\n]*(?:quetzal(?:es)?|gtq)(?!\p{L})`,
  "giu",
);
const DOLARES = /\$\s*\d/u;

// La negrita de WhatsApp («Q *9,999.00*») no puede esconder un precio.
const sinFormato = (texto: string) => texto.replace(/[*_~`]/g, "");
const aCentavos = (cifra: string) => Math.round(Number(cifra.replaceAll(",", "")) * 100);

/** Los centavos de cada precio escrito con su moneda. */
export function preciosEnTexto(texto: string): number[] {
  return [...sinFormato(texto).matchAll(PRECIO)].map((m) => aCentavos(m[1] ?? m[2]));
}

/**
 * Las cifras de tres dígitos o más que escribió una persona en el chat —el
 * presupuesto del cliente («tengo 1500») o un precio de Byron («1,375»)—, que el
 * bot puede repetir. Los dólares no: «$300» no autoriza «Q 300.00».
 */
export function montosDeLaPersona(texto: string): number[] {
  return [...sinFormato(texto).matchAll(/(?<![\d.,]|\$\s?)\d[\d,]*(?:\.\d+)?/gu)]
    .map((m) => aCentavos(m[0]))
    .filter((centavos) => centavos >= 100_00 && Number.isSafeInteger(centavos));
}

/**
 * Lo que el bot puede escribir como precio, separado en dos: `productos` son
 * los precios de producto (el campo `precio` de cada producto que mostró una
 * herramienta, `preciosProducto` del ejecutor) y `otros` todo lo demás que
 * mostró (cuotas, precios antes, el tope de una búsqueda; `precios` del
 * ejecutor, que puede traer también los de producto). Task 7 junta los de
 * TODA la conversación: repetir un precio ya dado no es inventarlo.
 */
export interface PreciosPermitidos {
  productos: ReadonlySet<number>;
  otros: ReadonlySet<number>;
}

/**
 * Los valores admitidos: cualquier permitido suelto (de producto u otro), las
 * sumas de 2 a 4 precios DE PRODUCTO escritos en el mismo mensaje (con
 * repetición: dos unidades del mismo producto) y el umbral del envío gratis;
 * más la cuota de 6 de cualquiera de ellos. Una cuota, un precio antes o un
 * tope no se suman: «precio + tope» no es el total de nada.
 *
 * Los sumandos tienen que estar en el mensaje: con los de toda la conversación,
 * tras tres consultas casi cualquier monto era suma de cuatro de ellos y un
 * precio inventado pasaba. Las sumas de tres y cuatro se comprueban contra las
 * de dos.
 */
class Permitidos {
  private readonly sueltos: ReadonlySet<number>;
  private readonly base: number[];
  private readonly pares = new Set<number>();

  constructor({ productos, otros }: PreciosPermitidos, escritos: ReadonlySet<number>) {
    const valido = (x: number) => Number.isSafeInteger(x) && x > 0;
    const deProducto = [...productos].filter(valido);
    this.base = deProducto.filter((p) => escritos.has(p));
    this.sueltos = new Set([...deProducto, ...[...otros].filter(valido)]);
    for (let i = 0; i < this.base.length; i += 1) {
      for (let j = i; j < this.base.length; j += 1) this.pares.add(this.base[i] + this.base[j]);
    }
  }

  private esSuma(x: number): boolean {
    if (this.pares.has(x)) return true;
    for (const a of this.base) if (this.pares.has(x - a)) return true;
    for (const p of this.pares) if (this.pares.has(x - p)) return true;
    return false;
  }

  private esValor(x: number): boolean {
    return x === UMBRAL_ENVIO_GRATIS_CENTS || this.sueltos.has(x) || this.esSuma(x);
  }

  /** El precio es un valor admitido o la cuota de 6 de uno. */
  admite(precio: number): boolean {
    if (this.esValor(precio)) return true;
    // calcularCuotaCents(x, 6) === precio ⇔ 6·(precio − 1) < x ≤ 6·precio.
    for (let x = 6 * precio; x > 6 * (precio - 1); x -= 1) {
      if (x > 0 && calcularCuotaCents(x, 6) === precio && this.esValor(x)) return true;
    }
    return false;
  }
}

/**
 * `null` si los montos y el largo están bien; si no, la corrección para el
 * modelo. `permitidos`: los precios que las herramientas devolvieron en la
 * conversación, ver `PreciosPermitidos`.
 */
export function revisarRespuesta(texto: string, permitidos: PreciosPermitidos): string | null {
  const problemas: string[] = [];

  if (texto.length > LARGO_MAXIMO) {
    problemas.push(
      `El mensaje tiene ${texto.length} caracteres y el tope es ${LARGO_MAXIMO}: escríbalo más corto.`,
    );
  }

  const precios = preciosEnTexto(texto);
  if (precios.length > 0) {
    const red = new Permitidos(permitidos, new Set(precios));
    const dudosos = [...new Set(precios.filter((p) => !red.admite(p)))];
    if (dudosos.length > 0) {
      problemas.push(
        `Estos montos no salieron de ninguna herramienta: ${dudosos.map(formatQ).join(", ")}. ` +
          "Use solo precios, precios antes y cuotas que devolvieron las herramientas, o sumas de " +
          "precios de producto y sus cuotas escribiendo en el mismo mensaje el precio de cada " +
          "producto que suma, o consulte de nuevo el producto con una herramienta. Si es el " +
          "presupuesto del cliente, diga «su presupuesto» sin escribir el monto.",
      );
    }
  }

  if (DOLARES.test(texto)) problemas.push("Los precios van solo en quetzales, no en dólares.");

  return problemas.length > 0 ? problemas.join("\n") : null;
}
