// La red de seguridad del bot (spec § Red de seguridad): antes de enviar, el
// texto de Claude se revisa en código. Todo «Q …» tiene que venir de una
// herramienta —o ser una suma o una cuota de lo que vino—, el mensaje no
// puede pasar del tope y no puede prometer lo que el negocio no definió. Es
// una red, no el control principal: lo principal son las instrucciones.
//
// Puro: sin red ni disco.
import { UMBRAL_ENVIO_GRATIS_CENTS } from "../cart/envio.ts";
import { calcularCuotaCents, formatQ } from "../format/precio.ts";

export const LARGO_MAXIMO = 1500;

// «Q 1,234.56», «Q1234», «Q 1,234», «Q1,234.5» y la forma de formatQ, con
// espacio duro (U+00A0). La Q no puede venir pegada a otra letra o cifra: en
// «SQ 12"» no hay un precio.
const PRECIO = /(?<![\p{L}\p{N}])Q[  ]?(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?(?![\d,]\d)/gu;

/** Los centavos de cada precio escrito en el texto, en orden de aparición. */
export function preciosEnTexto(texto: string): number[] {
  const precios: number[] = [];
  for (const m of texto.matchAll(PRECIO)) {
    const enteros = Number(m[1].replaceAll(",", ""));
    const decimales = m[2] === undefined ? 0 : Number(m[2].padEnd(2, "0"));
    precios.push(enteros * 100 + decimales);
  }
  return precios;
}

const NUMERO_O_PALABRA = String.raw`(?:\d+|un|una|uno|dos|tres|cuatro|cinco|seis|doce|dieciocho|veinticuatro|treinta y seis)`;
const PLAZO = String.raw`${NUMERO_O_PALABRA}\s+(?:mes|meses|año|años|anos)`;

/**
 * Lo que el bot no puede prometer: un plazo de garantía (no está definido,
 * CLAUDE.md § Decisiones abiertas), tiempos que nadie confirmó y descuentos.
 */
export const PROMESAS_PROHIBIDAS: RegExp[] = [
  new RegExp(String.raw`garant[ií]a[^.\n]{0,60}?(?<![\p{L}\p{N}])${PLAZO}(?![\p{L}])`, "iu"),
  new RegExp(String.raw`(?<![\p{L}\p{N}])${PLAZO}\s+de\s+garant[ií]a`, "iu"),
  /(?<![\p{L}])hoy\s+mismo(?![\p{L}])/iu,
  /(?<![\p{L}])(?:le|te|les)\s+avis(?:o|amos|ar[ée]|aremos)(?![\p{L}])/iu,
  /(?<![\p{L}])(?:le|te|les)\s+escrib(?:o|imos|ir[ée]|iremos)\s+mañana(?![\p{L}])/iu,
  /(?<![\p{L}])mañana\s+(?:le|te|les)\s+escrib/iu,
  /(?<![\p{L}])descuentos?(?![\p{L}])/iu,
];

/**
 * Los valores que un precio permitido puede tomar: cada permitido, las sumas
 * de 2 a 4 de ellos (con repetición: dos unidades del mismo producto) y el
 * umbral del envío gratis. Las sumas no se enumeran: con 100 permitidos las
 * de cuatro serían millones. Se guardan las de dos y las de tres y cuatro se
 * comprueban contra ellas.
 */
class Permitidos {
  private readonly base: number[];
  private readonly unos: ReadonlySet<number>;
  private readonly pares = new Set<number>();

  constructor(permitidos: ReadonlySet<number>) {
    this.base = [...permitidos].filter((x) => Number.isSafeInteger(x) && x > 0);
    this.unos = new Set(this.base);
    for (let i = 0; i < this.base.length; i += 1) {
      for (let j = i; j < this.base.length; j += 1) this.pares.add(this.base[i] + this.base[j]);
    }
  }

  private esSuma(x: number): boolean {
    if (this.unos.has(x) || this.pares.has(x)) return true;
    for (const a of this.base) if (this.pares.has(x - a)) return true;
    for (const p of this.pares) if (this.pares.has(x - p)) return true;
    return false;
  }

  private esValor(x: number): boolean {
    return x === UMBRAL_ENVIO_GRATIS_CENTS || this.esSuma(x);
  }

  /** El precio es un valor permitido o la cuota de 6 de uno. */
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
 * `permitidos` son los centavos que las herramientas devolvieron en la
 * conversación (no solo en este turno: repetir un precio ya dado no es
 * inventarlo).
 */
export function revisarRespuesta(texto: string, permitidos: ReadonlySet<number>): string | null {
  const problemas: string[] = [];

  if (texto.length > LARGO_MAXIMO) {
    problemas.push(
      `El mensaje tiene ${texto.length} caracteres y el tope es ${LARGO_MAXIMO}: escríbalo más corto.`,
    );
  }

  const precios = preciosEnTexto(texto);
  if (precios.length > 0) {
    const red = new Permitidos(permitidos);
    const dudosos = [...new Set(precios.filter((p) => !red.admite(p)))];
    if (dudosos.length > 0) {
      problemas.push(
        `Estos precios no salieron de ninguna herramienta: ${dudosos.map(formatQ).join(", ")}. ` +
          "Use solo precios, precios antes y cuotas que devolvieron las herramientas (o sus sumas), " +
          "o consulte de nuevo el producto con una herramienta.",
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
        "no dé plazos de garantía, tiempos ni descuentos; si el cliente los pide, páselo a Byron.",
    );
  }

  return problemas.length > 0 ? problemas.join("\n") : null;
}
