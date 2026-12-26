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
//  2. La moneda detrás: «2,450 quetzales», «2450 quetzal», «2450 GTQ».
//  3. En dólares: «$300», «US$ 300». Sonoro no da precios en dólares, así que
//     casi nunca estará permitido.
//  4. Sin moneda pero con forma de precio, «2,999.00» (miles y dos decimales),
//     si no lleva una unidad detrás.
//  5. Sin moneda, tras una palabra de precio: «cuesta 2999», «el total es
//     3,500», «un costo de unos 350». Solo de tres cifras en adelante y si la
//     cifra cierra la idea: «precio del 165 AS3» o «total de 900 W» no son
//     precios, ni «potencia RMS total: 1,200», ni el año de «queda en 2015».
//  6. En letras: «dos mil quetzales», «cuesta mil quinientos».
const UNIDAD = String.raw`(?:w|watts?|vatios?|hz|khz|v|mm|cm|m|kg|lbs?|ohms?|ohmios?|Ω|%|"|″)`;
const DE_POTENCIA = String.raw`(?:potencia|rms|watts?|vatios?|pmpo)(?:\s+(?:rms|m[aá]xim[oa]|pico|nominal|continu[oa]|de|en|salida)){0,3}`;
const PALABRA_DE_PRECIO =
  String.raw`(?:cuestan?|cost(?:ar[ií]an?|ar[aá]n?|[oó]|os?)|valen?|valor|valdr[ií]an?|salen?|saldr[ií]an?` +
  String.raw`|queda(?:n|r[ií]an?)?|precios?|(?<!${DE_POTENCIA}\s)total)`;
// «Le queda en 2015», «le queda de 2014», «le queda solo en 2012, 2013 y 2014»:
// tras estas palabras y «en» o «de», un año.
const ANIO_DEL_CARRO = String.raw`(?<!(?:salen?|saldr[ií]an?|queda(?:n|r[ií]an?)?)(?:\s+(?:solo|s[oó]lo|solamente|apenas|como))*\s+(?:en|de)\s+)|(?!(?:19[4-9]\d|20[0-3]\d)(?!\d))`;
// «Le queda de 2003 al 2018», «de 2016 en adelante»: son años del carro.
const VARIOS_ANIOS = String.raw`(?:19[4-9]\d|20[0-3]\d)(?:\s*(?:-|al?|y|o|hasta)\s*(?:19[4-9]\d|20[0-3]\d)(?![\d,.]\d)|\s+en\s+(?:adelante|delante))(?!\d)`;
// «200 por canal», «1200 en 1 ohm», «900 en RMS»: es potencia.
const POTENCIA_DETRAS = String.raw`\s+(?:por\s+canal|en\s+(?:\d+(?:\.\d+)?\s*(?:ohms?|ohmios?|Ω)|rms))`;
const CONECTOR = String.raw`(?:\s+(?:es|son|ser[ií]an?|de|en|a|por|total|final|contado|unos|unas|como|aproximadamente|alrededor|cerca|solo|s[oó]lo|solamente|apenas|tan|aproximado|normal)(?!\p{L})|\s*:)`;
const CIERRE = String.raw`(?=\s*(?:$|[.,;:!?)](?!\d)|(?:c\/u|cada|con|y|o|por|al|en|iva|más|mas|incluye|incluido|contado)(?!\p{L})))`;
const PRECIO = new RegExp(
  [
    String.raw`(?<![\p{L}\p{N}])(?:gtq|q)\.?\s?${MONTO}(?![\d,]\d)`,
    String.raw`(?<![\p{L}\p{N}.,])${MONTO}\s*(?:quetzal(?:es)?|gtq)(?!\p{L})`,
    String.raw`\$\s?${MONTO}(?![\d,]\d)`,
    String.raw`(?<![\p{L}\p{N}.,-])(\d{1,3}(?:,\d{3})+)\.(\d{2})(?!\d|\s*${UNIDAD}(?!\p{L}))`,
    String.raw`(?<!\p{L})${PALABRA_DE_PRECIO}${CONECTOR}*\s+(?:${ANIO_DEL_CARRO})(?!${VARIOS_ANIOS})(\d{1,3}(?:,\d{3})+|\d{3,})(?:\.(\d{1,2}))?(?!${POTENCIA_DETRAS})${CIERRE}`,
  ].join("|"),
  "giu",
);

// WhatsApp escribe la negrita como «*9,999.00*», y entre la Q y la cifra puede
// ir más de un espacio: ninguna de las dos cosas puede esconder un precio.
const sinFormato = (texto: string) => texto.replace(/[*_~`]/g, "").replace(/[^\S\n]+/gu, " ");

const aCentavos = (enteros: string, decimales: string | undefined) =>
  Number(enteros.replaceAll(",", "")) * 100 +
  (decimales === undefined ? 0 : Number(decimales.padEnd(2, "0")));

const EN_LETRAS: Readonly<Record<string, number>> = {
  ...{ un: 1, uno: 1, una: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7 },
  ...{ ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, trece: 13, catorce: 14, quince: 15 },
  ...{ dieciseis: 16, diecisiete: 17, dieciocho: 18, diecinueve: 19, veinte: 20, veinticinco: 25 },
  ...{ treinta: 30, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80 },
  ...{ noventa: 90, cien: 100, ciento: 100, doscientos: 200, trescientos: 300 },
  ...{ cuatrocientos: 400, quinientos: 500, seiscientos: 600, setecientos: 700 },
  ...{ ochocientos: 800, novecientos: 900 },
};
const LETRAS = String.raw`(?:mil|${Object.keys(EN_LETRAS).join("|")})`;
const NUMERO_EN_LETRAS = String.raw`((?:\d{1,3}\s)?${LETRAS}(?:\s(?:y\s)?${LETRAS})*)(?!\p{L})`;
const PRECIO_EN_LETRAS = new RegExp(
  String.raw`(?<![\p{L}\p{N}])${NUMERO_EN_LETRAS}\s(?:de\s)?quetzal(?:es)?(?!\p{L})` +
    String.raw`|(?<!\p{L})${PALABRA_DE_PRECIO}${CONECTOR}*\s${NUMERO_EN_LETRAS}(?!\s?${UNIDAD}(?!\p{L}))`,
  "giu",
);

/** «dos mil quinientos» → 2500. */
function numeroEnLetras(texto: string): number {
  let total = 0;
  let tramo = 0;
  for (const p of texto.split(/\s+/)) {
    if (p === "mil") {
      total += (tramo || 1) * 1000;
      tramo = 0;
    } else if (/^\d+$/.test(p)) tramo += Number(p);
    else if (Object.hasOwn(EN_LETRAS, p)) tramo += EN_LETRAS[p];
  }
  return total + tramo;
}

/** Desde cien: «cuesta un poco más» o «queda una» no son precios. */
const preciosEnLetras = (texto: string) =>
  [...sinTildes(texto).matchAll(PRECIO_EN_LETRAS)]
    .map((m) => numeroEnLetras((m[1] ?? m[2]).toLowerCase()))
    .filter((n) => n >= 100)
    .map((n) => n * 100);

const sinTildes = (texto: string) => texto.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Los centavos de cada precio escrito en el texto. */
export function preciosEnTexto(texto: string): number[] {
  const limpio = sinFormato(texto);
  const precios: number[] = [];
  for (const m of limpio.matchAll(PRECIO)) {
    // Cada forma captura enteros y decimales: el par que coincidió.
    let i = 1;
    while (m[i] === undefined) i += 2;
    precios.push(aCentavos(m[i], m[i + 1]));
  }
  return [...precios, ...preciosEnLetras(limpio)];
}

const DOLARES = new RegExp(
  String.raw`(?:us\s?)?\$\s?${MONTO}|${MONTO}\s*(?:d[oó]lares|usd)`,
  "giu",
);
const CIFRA_SUELTA = new RegExp(
  String.raw`(?<![\p{L}\p{N}.,/-])(\d{1,3}(?:,\d{3})+|\d{3,6})(?:\.(\d{1,2}))?(?![\p{L}\p{N}/-]|[.,]\d|\s*${UNIDAD}(?!\p{L}))`,
  "gu",
);
// «1375q», «1,500 Q».
const CON_Q_DETRAS = new RegExp(
  String.raw`(?<![\p{L}\p{N}.,/-])${MONTO}\s?q(?![\p{L}\p{N}])`,
  "giu",
);
// «2 mil», «2k»; «2k ohms» no.
const MILES = new RegExp(
  String.raw`(?<![\p{L}\p{N}.,])(\d{1,2}(?:\.\d)?)\s?(?:mil|k)(?!\p{L}|\s*${UNIDAD}(?!\p{L}))`,
  "giu",
);
// «Tengo dos mil», «mil quinientos», sin la moneda.
const SUELTO_EN_LETRAS = new RegExp(
  String.raw`(?<![\p{L}\p{N}])${NUMERO_EN_LETRAS}(?!\s?(?:${UNIDAD}(?!\p{L})|d[oó]lares))`,
  "giu",
);

/**
 * Los montos que escribió una persona en el chat —el presupuesto del cliente
 * («tengo 1500») o un precio de Byron («se la dejo en 1,375»)—, que el bot
 * puede repetir. Se lee más suelto que `preciosEnTexto`, sin pedir la moneda:
 * esto permite un monto, no lo rechaza. Los dólares no: «$300» no autoriza
 * «Q 300.00».
 */
export function montosDeLaPersona(texto: string): number[] {
  const limpio = sinFormato(texto).replace(DOLARES, " ");
  return [
    ...preciosEnTexto(limpio),
    ...[...limpio.matchAll(CIFRA_SUELTA)].map((m) => aCentavos(m[1], m[2])),
    ...[...limpio.matchAll(CON_Q_DETRAS)].map((m) => aCentavos(m[1], m[2])),
    ...[...limpio.matchAll(MILES)].map((m) => Math.round(Number(m[1]) * 1000) * 100),
    ...[...sinTildes(limpio).matchAll(SUELTO_EN_LETRAS)]
      .map((m) => numeroEnLetras(m[1].toLowerCase()))
      .filter((n) => n >= 100)
      .map((n) => n * 100),
  ];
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
// Un porcentaje solo puede ser un dato de la ficha (distorsión, fibra,
// protección UV, eficiencia), en una oración que no hable de plata.
const DATO_DE_FICHA =
  /(?<![\p{L}])(?:distorsi[oó]n|arm[oó]nica|thd|fibra|uv|eficiencia)(?![\p{L}])/iu;
// «Distorsión armónica total» es el nombre del dato, no el total de una compra.
// «Le queda» solo es plata si sigue una cifra que no sea un año («le queda un
// 10%»): «que le queda a su Corolla» habla del carro.
const HABLA_DE_PLATA =
  /(?<![\p{L}])(?:paga\p{L}*|pago|transferencia|precio|cuota\p{L}*|barat\p{L}*|rebaj\p{L}*|descuent\p{L}*|(?<!(?:arm[oó]nica|distorsi[oó]n|thd|eficiencia)\s)total|le\s+(?:hacemos|hago|damos|doy|dejamos|dejo|sale|cuesta)|le\s+queda\s+(?:(?:en|a|un|solo|como|por)\s+){0,2}(?!(?:19|20)\d\d(?!\d))\d|menos\s+\d)|(?<![\p{L}\p{N}])(?:gtq|q)\.?\s?\d/iu;

const oracionesDe = (texto: string) => texto.split(/(?<=[.!?])\s+|\n+/u);
// La plata se mira en la parte de la oración que trae el porcentaje: «cuesta
// Q 3,095.00 y su distorsión es de 0.05%» no habla de un descuento.
const clausulasDe = (oracion: string) => oracion.split(/[,;](?=\s)|\s+(?:y|e|pero)\s+/u);

const CIEN = /(?<![\d.,])100\s*(?:%|por\s+ciento)/giu;
// Estos no son un descuento ni al lado de un precio: «el kit 100% cobre cuesta
// Q 950.00», «confirmarle al 100% el precio».
const CIEN_DEL_MATERIAL =
  /(?<![\d.,])100\s*(?:%|por\s+ciento)(?=\s+(?:de\s+)?(?:cobre|aluminio|algod[oó]n|poli[eé]ster|original(?:es)?|nuev[oa]s?|segur[oa]s?|libre|compatibles?|ofc)(?![\p{L}]))/giu;
const CIEN_DE_CERTEZA =
  /(?<=(?<![\p{L}])(?:confirm|asegur|segur)\p{L}*(?:\s+\p{L}+){0,4}\s+al\s+)100\s*(?:%|por\s+ciento)/giu;
/**
 * «Confirmarle la compatibilidad al 100%», «estar 100% seguros», «100% cobre»:
 * no son un porcentaje de nada. Se quita el 100 % de cada cláusula que no hable
 * de plata ni de un descuento.
 */
const sinCienDeCortesia = (texto: string) =>
  oracionesDe(texto.replace(CIEN_DEL_MATERIAL, "").replace(CIEN_DE_CERTEZA, ""))
    .map((o) =>
      clausulasDe(o)
        .map((c) => (HABLA_DE_PLATA.test(c) || DESCUENTO.test(c) ? c : c.replace(CIEN, "")))
        .join(", "),
    )
    .join("\n");

/** «Le hacemos un 10%», «le sale 5% más barato»: un porcentaje que nadie definió. */
function porcentajeIndebido(texto: string): boolean {
  return oracionesDe(sinCienDeCortesia(texto)).some(
    (o) =>
      PORCENTAJE.test(o) &&
      (!DATO_DE_FICHA.test(o) ||
        clausulasDe(o).some((c) => PORCENTAJE.test(c) && HABLA_DE_PLATA.test(c))),
  );
}

/**
 * Del descuento solo se puede decir que por transferencia «se le podría hacer»
 * (DESCUENTO_BOT, lib/politicas.ts): en la misma oración, como posibilidad, y
 * sin cifras; tampoco un porcentaje en otra parte del mensaje.
 */
function descuentoIndebido(texto: string): boolean {
  const oraciones = oracionesDe(texto).filter((o) => DESCUENTO.test(o));
  if (oraciones.length === 0) return false;
  return (
    PORCENTAJE.test(sinCienDeCortesia(texto)) ||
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
  } else if (porcentajeIndebido(texto)) {
    problemas.push(
      "No escriba porcentajes: solo los de la ficha técnica (distorsión, eficiencia, materiales) " +
        "y «confirmarle al 100%», sin hablar de precios en la misma frase.",
    );
  }

  return problemas.length > 0 ? problemas.join("\n") : null;
}
