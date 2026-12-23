// La red de seguridad del bot (spec § Red de seguridad): antes de enviar, el
// texto de Claude se revisa en código. Todo precio («Q …», «GTQ …», «…
// quetzales») tiene que venir de una herramienta —o ser una suma de precios
// de producto escritos en el mismo mensaje, o una cuota—, el mensaje no
// puede pasar del tope y no puede prometer lo que el negocio no definió. Es
// una red, no el control principal: lo principal son las instrucciones.
//
// Puro: sin red ni disco.
import { UMBRAL_ENVIO_GRATIS_CENTS } from "../cart/envio.ts";
import { calcularCuotaCents, formatQ } from "../format/precio.ts";
import { DESCUENTO_BOT } from "../politicas.ts";

export const LARGO_MAXIMO = 1500;

// Un monto: «2,450», «2450», con o sin decimales («2,450.00», «1,234.5»).
const MONTO = String.raw`(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?`;

// Dos formas, en una sola expresión para conservar el orden del texto:
//  1. Símbolo delante: «Q 1,234.56», «Q1234», «Q.2,450.00», «Q. 2,450»,
//     «q 2,450.00», «GTQ 2,450.00» y la forma de formatQ, con espacio duro
//     (U+00A0). El símbolo no puede venir pegado a otra letra o cifra: en
//     «SQ 12"» no hay un precio.
//  2. La palabra detrás: «2,450 quetzales», «2450 quetzal».
const PRECIO = new RegExp(
  String.raw`(?<![\p{L}\p{N}])(?:gtq|q)\.?[ \u00A0]?${MONTO}(?![\d,]\d)` +
    String.raw`|(?<![\p{L}\p{N}.,])${MONTO}[ \u00A0]*quetzal(?:es)?(?!\p{L})`,
  "giu",
);

/** Los centavos de cada precio escrito en el texto, en orden de aparición. */
export function preciosEnTexto(texto: string): number[] {
  const precios: number[] = [];
  for (const m of texto.matchAll(PRECIO)) {
    const enteros = m[1] ?? m[3];
    const decimales = m[1] !== undefined ? m[2] : m[4];
    precios.push(
      Number(enteros.replaceAll(",", "")) * 100 +
        (decimales === undefined ? 0 : Number(decimales.padEnd(2, "0"))),
    );
  }
  return precios;
}

const NUMERO_O_PALABRA = String.raw`(?:\d+|un|una|uno|dos|tres|cuatro|cinco|seis|doce|dieciocho|veinticuatro|treinta y seis)`;
// «6 meses» es el único plazo de garantía confirmado (GARANTIA_PLAZO).
// «Un día» y «una semana» son además habla corriente («pase un día a la
// tienda»): solo cuentan como plazo tras una preposición, un «tiene», un «dura»,
// un «cubre», un «garantía es» o «garantía:», o seguidos de «de garantía» o
// «para reclamar».
const DIA_SEMANA = String.raw`(?:un|una)\s+(?:d[ií]a|semana)`;
const ANTES_DE_PLAZO =
  String.raw`(?:(?<![\p{L}])(?:de|por|en|hasta|durante|dentro\s+de|tiene|tienen|hay|son|dura|duran|cubre|cubren|(?:garant[ií]a|plazo)\s+(?:es|ser[ií]a))\s+|(?:garant[ií]a|reclamos?|plazo)\s*:\s*)` +
  String.raw`(?:(?:s[oó]lo|solamente|apenas|[uú]nicamente)\s+)?`;
const PLAZO =
  String.raw`(?:(?!(?:6|seis)\s+meses(?![\p{L}]))(?!${DIA_SEMANA}(?![\p{L}]))${NUMERO_O_PALABRA}\s+` +
  String.raw`(?:d[ií]as?|semanas?|mes|meses|año|años|anos)` +
  String.raw`|(?<=${ANTES_DE_PLAZO})${DIA_SEMANA}` +
  String.raw`|${DIA_SEMANA}(?=\s+(?:de\s+garant|para\s+reclam))` +
  String.raw`|de\s+por\s+vida|vitalici[oa])`;

/**
 * Lo que el bot no puede prometer: un plazo de garantía o de reclamo que no
 * sea el confirmado, tiempos que nadie confirmó. Los descuentos,
 * aparte: `descuentoIndebido`.
 */
export const PROMESAS_PROHIBIDAS: RegExp[] = [
  new RegExp(
    String.raw`(?:garant[ií]a|reclamos?)[^.\n]{0,60}?(?<![\p{L}\p{N}])${PLAZO}(?![\p{L}])`,
    "iu",
  ),
  new RegExp(String.raw`(?<![\p{L}\p{N}])${PLAZO}\s+de\s+garant[ií]a`, "iu"),
  new RegExp(String.raw`(?<![\p{L}\p{N}])${PLAZO}\s+para\s+reclam`, "iu"),
  /(?<![\p{L}])hoy\s+mismo(?![\p{L}])/iu,
  /(?<![\p{L}])(?:le|te|les)\s+avis(?:o|amos|ar[ée]|aremos)(?![\p{L}])/iu,
  /(?<![\p{L}])(?:le|te|les)\s+escrib(?:o|imos|ir[ée]|iremos)\s+mañana(?![\p{L}])/iu,
  /(?<![\p{L}])mañana\s+(?:le|te|les)\s+escrib/iu,
];

// Un descuento dicho de cualquier forma: «descuento», «rebaja», «precio
// especial» o «10% menos».
const DESCUENTO =
  /(?<![\p{L}])(?:descuentos?|rebaj\p{L}*|precios?\s+especial(?:es)?)(?![\p{L}])|\d\s*(?:%|por\s+ciento)\s+(?:de\s+)?menos(?![\p{L}])/iu;
const PORCENTAJE = /\d\s*%|(?<![\p{L}])por\s+ciento(?![\p{L}])/iu;
// «Antes de confirmarle al 100%» es la frase que piden las instrucciones para
// la compatibilidad, no un descuento.
const CONFIRMAR_DEL_TODO = /(confirm\p{L}*\s+)al\s+100\s*(?:%|por\s+ciento)/giu;

/**
 * Del descuento solo se puede decir que por transferencia «se le podría hacer»
 * (DESCUENTO_BOT, lib/politicas.ts): en la misma oración, como posibilidad, y
 * sin cifras; tampoco un porcentaje en otra parte del mensaje.
 */
function descuentoIndebido(texto: string): boolean {
  const oraciones = texto.split(/(?<=[.!?])\s+|\n+/u).filter((o) => DESCUENTO.test(o));
  if (oraciones.length === 0) return false;
  return (
    PORCENTAJE.test(texto.replace(CONFIRMAR_DEL_TODO, "$1")) ||
    oraciones.some((o) => !/transferencia/iu.test(o) || !/podr[ií]a/iu.test(o) || /\d/.test(o))
  );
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
 * `null` si el texto se puede enviar; si no, la corrección para el modelo.
 * `permitidos`: los precios que las herramientas devolvieron en la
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
        `Estos precios no salieron de ninguna herramienta: ${dudosos.map(formatQ).join(", ")}. ` +
          "Use solo precios, precios antes y cuotas que devolvieron las herramientas, o sumas de " +
          "precios de producto y sus cuotas escribiendo en el mismo mensaje el precio de cada " +
          "producto que suma, o consulte de nuevo el producto con una herramienta.",
      );
    }
  }

  const promesas = PROMESAS_PROHIBIDAS.flatMap((re) => {
    const m = texto.match(re);
    return m ? [`«${m[0]}»`] : [];
  });
  if (promesas.length > 0) {
    problemas.push(
      `El mensaje promete algo que Sonoro no definió (${promesas.join(", ")}): ` +
        "el único plazo de garantía es de 6 meses para reclamar, y no prometa tiempos.",
    );
  }

  if (descuentoIndebido(texto)) {
    problemas.push(
      "Del descuento solo puede decir, en una misma oración y sin porcentajes ni cantidades: " +
        `«${DESCUENTO_BOT}» Si el cliente quiere concretarlo, páselo a Byron.`,
    );
  }

  return problemas.length > 0 ? problemas.join("\n") : null;
}
