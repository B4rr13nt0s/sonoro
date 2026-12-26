// Las herramientas del bot (spec § Lo que el bot sabe hacer): lo único de
// donde el bot puede sacar un precio, una especificación, una existencia o una
// compatibilidad. Se apoyan en lo mismo que la web —la búsqueda de /buscar,
// la ficha, el selector de vehículos— y devuelven los datos ya formateados
// (formatQ, lineaCuota, absoluteUrl).
//
// `ejecutarHerramienta` no confía en el JSON del modelo: lo valida, topa lo
// que devuelve y nunca lanza. Junto al resultado devuelve los centavos que
// muestra, con los que la red de seguridad (seguridad.ts) reconoce los
// precios que el bot puede escribir.
import type { BetaTool } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import { z } from "zod";

import {
  buscar,
  deLaCategoriaNombrada,
  distancia,
  normalizar,
  type ProductoBuscable,
} from "../busqueda/busqueda.ts";
import { sinonimosDe } from "../busqueda/sinonimos.ts";
import { CATEGORIAS_SITIO, perteneceACategoria } from "../catalog/categorias.ts";
import { ordenarMarcas } from "../catalog/marcas.ts";
import { compararRelevancia } from "../catalog/orden.ts";
import type { Disponibilidad, ProductoTarjeta, Spec } from "../catalog/types.ts";
import { etiquetaGeneracion, generaciones } from "../chat/vehiculo.ts";
import { calcularCuotaCents, formatQ, lineaCuota } from "../format/precio.ts";
import { absoluteUrl } from "../seo/site.ts";
import { compatibilidad, type ProductoCompatible } from "../vehiculos/compatibilidad.ts";
import { notaReceptor } from "../vehiculos/textos.ts";
import { resolverSeleccion } from "../vehiculos/url.ts";
import type { ContextoBot } from "./catalogo.ts";
import { preciosEnTexto } from "./seguridad.ts";

export const MAX_PRODUCTOS_BUSQUEDA = 10;
export const MAX_PRODUCTOS_POR_GRUPO = 8;
/** Cuántos de menor precio se agregan cuando la lista no cabe entera. */
export const MAX_MAS_ECONOMICOS = 3;
const MAX_TEXTO = 300;

// ---------------------------------------------------------------------------
// Definiciones para Claude
// ---------------------------------------------------------------------------

const NOMBRES_CATEGORIAS = CATEGORIAS_SITIO.map((c) => c.nombre).join(", ");

export const HERRAMIENTAS: BetaTool[] = [
  {
    name: "buscar_productos",
    description:
      "Busca productos del catálogo de Sonoro con la misma búsqueda del sitio. Úsela cada vez que " +
      "vaya a mencionar productos, precios o existencias: es la única fuente de esos datos. " +
      "`consulta` es texto libre como lo escribiría el cliente («subwoofer 12 pulgadas», «bocinas 6.5», " +
      "«amplificador 4 canales», un código como «SQ12-D2»); la búsqueda entiende medidas, ohm, watts, " +
      "canales y rangos («de 8 a 10 pulgadas», «más de 500 W»). Los demás campos filtran antes de " +
      "buscar; use null para no filtrar. Con `consulta` vacía y algún filtro, lista por relevancia. " +
      `Categorías: ${NOMBRES_CATEGORIAS}. Devuelve hasta ${MAX_PRODUCTOS_BUSQUEDA} productos con precio, ` +
      "disponibilidad, specs destacadas y enlace, más el total; si hay más de los que caben, " +
      "`masEconomicos` trae los de menor precio de TODOS los resultados. No ofrece lo agotado " +
      "(salvo que la consulta sea un código exacto). Si `modo` no es «exacta», los resultados son " +
      "aproximados y `correccion` o `cercania` dicen por qué: dígaselo al cliente. " +
      "Si viene `marcaNoManejada`, Sonoro no ofrece esa marca: dígaselo al cliente con claridad y " +
      "ofrézcale los productos devueltos, que son de las marcas que sí maneja con lo demás que " +
      "pidió. Si `aviso` dice «Quizá quiso decir…», se buscó esa marca: menciónelo.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        consulta: {
          type: "string",
          description:
            "Lo que se busca, en palabras del cliente. Puede ir vacío si hay algún filtro.",
        },
        categoria: {
          type: ["string", "null"],
          description: `Una categoría del sitio (${NOMBRES_CATEGORIAS}) o null.`,
        },
        marca: {
          type: ["string", "null"],
          description: "Marca del producto (p. ej. «Memphis») o null.",
        },
        uso: {
          // Con `enum` la API no acepta una lista de tipos: va en `anyOf`.
          anyOf: [{ type: "string", enum: ["carro", "marino", "motorsports"] }, { type: "null" }],
          description:
            "Para qué es el equipo: carro, marino (lanchas) o motorsports (UTV), o null.",
        },
        precio_max_q: {
          type: ["number", "null"],
          description: "Precio máximo en quetzales, IVA incluido (p. ej. 1500), o null.",
        },
        solo_disponibles: {
          type: ["boolean", "null"],
          description: "true para dejar fuera lo que es bajo pedido; null o false para incluirlo.",
        },
      },
      required: ["consulta", "categoria", "marca", "uso", "precio_max_q", "solo_disponibles"],
    },
  },
  {
    name: "ver_producto",
    description:
      "La ficha completa de un producto por su código (sku, el «Código» que ve el cliente): " +
      "descripción, ficha técnica completa, precio, precio antes (si lo hay), cuota, disponibilidad y " +
      "enlace. Úsela antes de responder una pregunta sobre un dato de un producto (watts RMS, " +
      "impedancia, medidas, qué trae). Lo que la ficha no trae, el fabricante no lo publica.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        sku: { type: "string", description: "El código del producto, p. ej. «SQ12-D2»." },
      },
      required: ["sku"],
    },
  },
  {
    name: "listar_marcas",
    description:
      "Las marcas que vende Sonoro, en el orden del negocio, con cuántos productos tiene cada una. " +
      "Con una categoría, solo las marcas que tienen productos en ella. Úsela cuando el cliente " +
      "pregunte qué marcas manejan.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        categoria: {
          type: ["string", "null"],
          description: `Una categoría del sitio (${NOMBRES_CATEGORIAS}) o null para todas.`,
        },
      },
      required: ["categoria"],
    },
  },
  {
    name: "compatibilidad_vehiculo",
    description:
      "Qué receptores (radios) y bocinas del catálogo caben en un carro, según la guía de marcos " +
      "que usa el sitio, y si necesitan una pieza o accesorios. Si falta un dato devuelve `falta` " +
      "(modelo, año o versión) con las `opciones` de la guía: si el cliente ya lo dijo, vuelva a " +
      "llamarla con el nombre tal como está en la lista; si no, pregúnteselo. Si el " +
      "vehículo no está en la guía devuelve `noEstaEnLaGuia`. Cada lista trae algunos productos; los " +
      "códigos de los demás que también caben vienen en `tambienCaben`. Solo cubre receptores y bocinas de " +
      "carro.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        marca: {
          type: "string",
          description:
            "Marca del carro («Toyota»). Si el cliente solo dijo el modelo y es de una sola marca, " +
            "póngala usted; si lo hacen varias (un «pickup», una «Sprinter»), pregúntele cuál.",
        },
        modelo: {
          type: "string",
          description: "Modelo que dijo el cliente, completo («Corolla», «Corolla Cross», «320i»).",
        },
        anio: { type: ["integer", "null"], description: "Año del carro; null si no lo ha dicho." },
        version: {
          type: ["string", "null"],
          description:
            "null en la primera llamada. Si la herramienta devolvió versiones, la de la lista que " +
            "corresponde a lo que dijo el cliente de su carro, escrita igual; «ninguna» si dijo " +
            "otra. Nunca por lo que quiere comprar.",
        },
      },
      required: ["marca", "modelo", "anio", "version"],
    },
  },
  {
    name: "pasar_a_byron",
    description:
      "Pasa la conversación a Byron, el encargado de Sonoro. Úsela cuando el cliente pide una " +
      "persona, quiere cerrar un pedido, negociar precio, concretar un descuento del que usted ya le habló, o pregunta por " +
      "condiciones no publicadas; cuando quiere una instalación y ya se reunieron los " +
      "datos; cuando hay un reclamo, un producto con falla o un pedido ya hecho; cuando el cliente está " +
      "molesto; cuando falta información o el tema está fuera de alcance; o cuando no pudo " +
      "resolver tras dos intentos. Después de usarla no escriba nada más en ese turno.",
    strict: true,
    input_schema: {
      type: "object",
      additionalProperties: false,
      properties: {
        motivo: {
          type: "string",
          description:
            "Motivo corto, para Byron (p. ej. «quiere cerrar el pedido»). En una instalación, los " +
            "datos reunidos: qué instalar, modelo y año.",
        },
        pidio_persona: {
          type: "boolean",
          description:
            "true solo si el cliente pidió expresamente hablar con una persona; si no, false. " +
            "Decide qué frase recibe el cliente.",
        },
        mensaje: {
          type: ["string", "null"],
          description:
            "null, salvo al pasar el chat para que el instalador confirme si un producto le queda al " +
            "vehículo: ahí, lo que recibe el cliente («Según nuestra documentación, … pero antes de " +
            "confirmarle al 100% permítame consultarle a nuestro instalador.»).",
        },
      },
      required: ["motivo", "pidio_persona", "mensaje"],
    },
  },
];

// ---------------------------------------------------------------------------
// Validación de lo que manda el modelo
// ---------------------------------------------------------------------------

// Los campos que pueden ir en null también se aceptan ausentes: el modo
// estricto los manda siempre, y faltar no cambia lo que significan.
const textoCorto = z.string().max(MAX_TEXTO);
const opcional = <T extends z.ZodType>(t: T) => t.nullish().transform((v) => v ?? null);

const BuscarSchema = z.strictObject({
  // Una consulta larga se recorta y se busca: el modelo pudo pegar el mensaje
  // entero del cliente, y eso no es un error.
  consulta: z
    .string()
    .max(20_000)
    .transform((t) => t.slice(0, MAX_TEXTO)),
  categoria: opcional(z.string().max(60)),
  marca: opcional(z.string().max(60)),
  uso: opcional(z.enum(["carro", "marino", "motorsports"])),
  precio_max_q: opcional(z.number().finite().positive().max(10_000_000)),
  solo_disponibles: opcional(z.boolean()),
});
const VerProductoSchema = z.strictObject({ sku: z.string().min(1).max(60) });
const ListarMarcasSchema = z.strictObject({ categoria: opcional(z.string().max(60)) });
const CompatibilidadSchema = z.strictObject({
  marca: textoCorto.min(1),
  modelo: textoCorto.min(1),
  anio: opcional(z.number().int()),
  version: opcional(textoCorto),
});

// ---------------------------------------------------------------------------
// Salida
// ---------------------------------------------------------------------------

/**
 * Lo que devuelve una herramienta. `precios`: los centavos de TODO precio que
 * muestra `resultado` (precio, precio antes, cuota, tope de la búsqueda…).
 * `preciosProducto`: de esos, solo los precios de producto (el campo
 * `precio`), los únicos que la red de seguridad deja sumar. Task 7 los junta
 * en un `PreciosPermitidos` (seguridad.ts): `productos` ← `preciosProducto`,
 * `otros` ← `precios`.
 */
export interface Ejecucion {
  resultado: string;
  precios: number[];
  preciosProducto: number[];
  /** Solo en los `{ error }`: el agente lo manda como `is_error` en el tool_result. */
  esError?: true;
}

/** Lo que una herramienta arma: el objeto que verá el modelo y los centavos que muestra. */
class Salida {
  readonly precios: number[] = [];
  readonly preciosProducto: number[] = [];

  /**
   * Precio, precio antes y (solo `conCuota`) cuota de un producto, con los
   * centavos anotados. La cuota va solo en ver_producto: en las listas el
   * modelo la repetía en cada precio, y el cliente la quiere solo si pregunta.
   */
  precio(
    p: { precioCents: number; sku: string },
    precioAntesCents: number | undefined,
    conCuota = false,
  ) {
    this.preciosProducto.push(p.precioCents);
    this.precios.push(p.precioCents);
    const salida: { precio: string; precioAntes?: string; cuota?: string } = {
      precio: formatQ(p.precioCents),
    };
    if (conCuota) {
      this.precios.push(calcularCuotaCents(p.precioCents, 6));
      salida.cuota = lineaCuota(p.precioCents);
    }
    if (precioAntesCents !== undefined) {
      this.precios.push(precioAntesCents);
      salida.precioAntes = formatQ(precioAntesCents);
    }
    return salida;
  }

  /** Un texto libre de la búsqueda («Precio hasta Q 1,000.00»): sus precios también se muestran. */
  texto<T extends string | null>(t: T): T {
    if (t) this.precios.push(...preciosEnTexto(t));
    return t;
  }

  cerrar(objeto: unknown): Ejecucion {
    return {
      resultado: JSON.stringify(objeto),
      precios: this.precios,
      preciosProducto: this.preciosProducto,
    };
  }
}

function error(mensaje: string): Ejecucion {
  return {
    resultado: JSON.stringify({ error: mensaje }),
    precios: [],
    preciosProducto: [],
    esError: true,
  };
}

const DISPONIBILIDAD: Record<Disponibilidad, string> = {
  disponible: "disponible",
  bajo_pedido: "bajo pedido",
  agotado: "agotado",
};

const urlDe = (slug: string) => absoluteUrl(`/producto/${slug}`);
const specTexto = (s: Spec) => `${s.etiqueta}: ${s.valor}`;

function tarjeta(p: ProductoTarjeta, ctx: ContextoBot, salida: Salida) {
  return {
    sku: p.sku,
    nombre: p.nombre,
    marca: p.marca,
    categoria: p.categoria,
    ...salida.precio(p, ctx.fichas.get(p.sku)?.precioAntesCents),
    disponibilidad: DISPONIBILIDAD[p.disponibilidad],
    destacadas: p.specsDestacadas.map(specTexto),
    url: urlDe(p.slug),
  };
}

// ---------------------------------------------------------------------------
// Nombres que escribe el modelo → los del catálogo
// ---------------------------------------------------------------------------

/** Para comparar nombres y códigos sin mayúsculas, acentos, espacios ni guiones. */
const compacto = (texto: string) => normalizar(texto).replace(/[^a-z0-9]/g, "");

/** La palabra, y sin la «s» o la «es» del plural: «parlantes» → «parlante». */
const formas = (palabra: string) => [
  palabra,
  palabra.replace(/s$/, ""),
  palabra.replace(/es$/, ""),
];

/**
 * La categoría del sitio que nombra lo escrito: su nombre o su slug, en
 * singular o plural, o una palabra de SINONIMOS («radios» → Receptores,
 * «subs» → Subwoofers), leída con `sinonimosDe` (Object.hasOwn por dentro).
 */
function categoriaDe(escrita: string): string | null {
  const escritas = formas(compacto(escrita)).filter((f) => f !== "");
  const buscadas = new Set(
    escritas.flatMap((f) => [f, ...sinonimosDe(f).map(compacto)]).flatMap(formas),
  );
  const c = CATEGORIAS_SITIO.find((x) =>
    [...formas(compacto(x.nombre)), compacto(x.slug)].some((f) => buscadas.has(f)),
  );
  return c?.nombre ?? null;
}

const palabrasMarca = (texto: string) =>
  normalizar(texto)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

export type MarcaResuelta =
  | { tipo: "marca"; marca: string; quiza: boolean }
  /** Lo escrito calza con varias marcas: no se sabe cuál, pero no es «no la maneja». */
  | { tipo: "ambigua" }
  /** Ninguna marca del catálogo: Sonoro no la maneja. */
  | { tipo: "ninguna" };

/**
 * Cómo SUENA una palabra para quien habla español (decisión de Byron): se
 * escribe «memfis» por Memphis, «roquford» por Rockford, «serwin» por Cerwin.
 * Recibe texto normalizado (minúsculas, sin acentos). El orden importa: c+e/i
 * pasa a s ANTES de que k y qu pasen a c, para que «ke»/«que» no acaben en
 * «se».
 */
export function fonetica(palabra: string): string {
  return (
    palabra
      .replace(/ph/g, "f")
      .replace(/c([ei])/g, "s$1")
      .replace(/qu/g, "c")
      .replace(/k/g, "c")
      .replace(/v/g, "b")
      .replace(/z/g, "s")
      // La h muda; la de «ch» suena y se queda.
      .replace(/(?<!c)h/g, "")
      .replace(/(.)\1+/g, "$1")
      .replace(/y$/, "i")
  );
}

/** Errores de escritura que se perdonan, como en /buscar: nunca en palabras de menos de 4 letras. */
const tolerancia = (palabra: string) => (palabra.length >= 7 ? 2 : palabra.length >= 4 ? 1 : 0);

/**
 * La marca del catálogo que nombra lo escrito, en este orden:
 *  1. el nombre entero sin separadores («Cerwin Vega», «cerwin-vega»);
 *  2. el principio del nombre o de una de sus palabras («rockford»,
 *     «fosgate», «cerwin»), si calza con UNA sola marca;
 *  3. un error de escritura («Rockfort», «Cervin Vega», «memfis»): el nombre
 *     entero o una de sus palabras, llevados a su sonido (`fonetica`), a
 *     `distancia` (la de lib/busqueda/) dentro de la tolerancia, si señala a
 *     UNA sola marca; se avisa como «quizá».
 *
 * Pura y exportada para probar el caso ambiguo con marcas inventadas.
 */
export function resolverMarca(escrita: string, marcas: readonly string[]): MarcaResuelta {
  const buscada = compacto(escrita);
  if (!buscada) return { tipo: "ninguna" };
  const exacta = marcas.find((m) => compacto(m) === buscada);
  if (exacta) return { tipo: "marca", marca: exacta, quiza: false };

  const escritas = palabrasMarca(escrita);
  const frase = escritas.join(" ");
  if (frase.length >= 3) {
    const calzan = marcas.filter((m) => {
      const nombre = palabrasMarca(m);
      // Desde el principio del nombre o desde cualquiera de sus palabras.
      return nombre.some((_, i) => nombre.slice(i).join(" ").startsWith(frase));
    });
    if (calzan.length === 1) return { tipo: "marca", marca: calzan[0], quiza: false };
    if (calzan.length > 1) return { tipo: "ambigua" };
  }

  // Las dos formas se comparan por cómo suenan, con la tolerancia de lo
  // escrito ya llevado a su sonido.
  const cerca = (a: string, b: string) => {
    const [fa, fb] = [fonetica(a), fonetica(b)];
    const max = tolerancia(fa);
    return fa === fb || (max > 0 && distancia(fa, fb, max) <= max);
  };
  const parecidas = marcas.filter((m) => {
    const nombre = palabrasMarca(m);
    return (
      cerca(buscada, compacto(m)) ||
      escritas.some((e) => e.length >= 3 && nombre.some((n) => n.length >= 4 && cerca(e, n)))
    );
  });
  if (parecidas.length === 1) return { tipo: "marca", marca: parecidas[0], quiza: true };
  if (parecidas.length > 1) return { tipo: "ambigua" };
  return { tipo: "ninguna" };
}

/** Las marcas de los productos, en el orden del negocio (ORDEN_MARCAS). */
function marcasDelCatalogo(productos: readonly ProductoBuscable[]): string[] {
  const nombres = [...new Set(productos.map((p) => p.marca))];
  return ordenarMarcas(
    nombres.map((nombre) => ({ nombre, slug: palabrasMarca(nombre).join("-") })),
  ).map((m) => m.nombre);
}

// ---------------------------------------------------------------------------
// buscar_productos
// ---------------------------------------------------------------------------

function buscarProductos(input: z.infer<typeof BuscarSchema>, ctx: ContextoBot): Ejecucion {
  const salida = new Salida();
  const consulta = input.consulta.trim();
  // Una «marca» vacía o de pura puntuación («---») no es un filtro.
  const marcaEscrita = input.marca !== null && compacto(input.marca) !== "" ? input.marca : null;
  const hayFiltro =
    input.categoria !== null ||
    marcaEscrita !== null ||
    input.uso !== null ||
    input.precio_max_q !== null ||
    input.solo_disponibles === true;
  if (!consulta && !hayFiltro) {
    return error("Escriba qué busca en `consulta` o use al menos un filtro.");
  }

  const vacio = (aviso: string) => salida.cerrar({ total: 0, productos: [], aviso });

  let categoria: string | null = null;
  if (input.categoria !== null) {
    categoria = categoriaDe(input.categoria);
    if (!categoria) {
      return vacio(
        `«${input.categoria}» no es una categoría del sitio. Las categorías son: ${NOMBRES_CATEGORIAS}.`,
      );
    }
  }
  let marca: string | null = null;
  let aviso: string | null = null;
  let marcaNoManejada: string | null = null;
  const marcas = marcasDelCatalogo(ctx.productos);
  if (marcaEscrita !== null) {
    const r = resolverMarca(marcaEscrita, marcas);
    if (r.tipo === "ambigua") {
      // Calza con varias: no es «no la maneja», solo no se sabe cuál.
      return vacio(
        `No reconocí la marca «${marcaEscrita}». Las marcas disponibles son: ${marcas.join(", ")}.`,
      );
    }
    if (r.tipo === "marca") {
      marca = r.marca;
      if (r.quiza) aviso = `Quizá quiso decir «${r.marca}».`;
    } else {
      // Marca que Sonoro no maneja (spec, decisión de Byron): no se devuelve
      // cero, sino la misma búsqueda sin la marca, y se dice.
      marcaNoManejada = marcaEscrita;
      aviso =
        `Sonoro no maneja la marca «${marcaEscrita}». ` +
        "Estos son productos de las marcas que sí maneja con lo demás que pidió.";
    }
  }
  const maxCents = input.precio_max_q === null ? null : Math.round(input.precio_max_q * 100);

  const filtrados = ctx.productos.filter(
    (p) =>
      (categoria === null || perteneceACategoria(p, categoria)) &&
      (marca === null || p.marca === marca) &&
      // Un producto sin `uso` es de carro (CLAUDE.md § Patrones).
      (input.uso === null || (p.uso ?? ["carro"]).includes(input.uso)) &&
      (maxCents === null || p.precioCents <= maxCents) &&
      (input.solo_disponibles !== true || p.disponibilidad === "disponible"),
  );

  // Lo agotado no se ofrece; sí sale si el cliente pregunta por ese código.
  const esCodigo =
    consulta !== "" && ctx.productos.some((p) => compacto(p.sku) === compacto(consulta));
  const ofrecible = (p: ProductoBuscable) => esCodigo || p.disponibilidad !== "agotado";

  let lista: ProductoBuscable[];
  let detalles: Record<string, unknown>;
  if (consulta) {
    const r = buscar(filtrados, consulta, compararRelevancia);
    lista = r.productos.filter(ofrecible);
    detalles = {
      modo: r.modo,
      correccion: salida.texto(r.correccion),
      cercania: salida.texto(r.cercania),
      filtrosDeLaConsulta: r.aplicados.map((a) => salida.texto(a)),
    };
  } else {
    lista = filtrados.filter(ofrecible).sort(compararRelevancia);
    detalles = { modo: "lista", correccion: null, cercania: null, filtrosDeLaConsulta: [] };
  }

  const filtros: Record<string, unknown> = {};
  if (categoria) filtros.categoria = categoria;
  if (marca) filtros.marca = marca;
  if (input.uso) filtros.uso = input.uso;
  if (maxCents !== null) {
    filtros.precioMaximo = formatQ(maxCents);
    salida.precios.push(maxCents);
  }
  if (input.solo_disponibles) filtros.soloDisponibles = true;

  if (marcaNoManejada !== null && lista.length === 0) {
    aviso =
      `Sonoro no maneja la marca «${marcaNoManejada}». Tampoco hay productos de otras ` +
      `marcas con lo demás que pidió. Las marcas que sí maneja son: ${marcas.join(", ")}.`;
  }

  return salida.cerrar({
    ...(marcaNoManejada !== null ? { marcaNoManejada } : {}),
    ...(aviso !== null ? { aviso } : {}),
    total: lista.length,
    ...detalles,
    filtros,
    productos: lista.slice(0, MAX_PRODUCTOS_BUSQUEDA).map((p) => tarjeta(p, ctx, salida)),
    // Sin esto el modelo llamaba «el más económico» al más barato de los que
    // vio, con otros más baratos fuera de la lista.
    ...(lista.length > MAX_PRODUCTOS_BUSQUEDA
      ? {
          // Solo de lo que pidió: con «bocinas» lo más barato eran una rejilla y un alza.
          masEconomicos: [...deLaCategoriaNombrada(lista, consulta)]
            .sort((a, b) => a.precioCents - b.precioCents || compararRelevancia(a, b))
            .slice(0, MAX_MAS_ECONOMICOS)
            .map((p) => tarjeta(p, ctx, salida)),
        }
      : {}),
  });
}

// ---------------------------------------------------------------------------
// ver_producto
// ---------------------------------------------------------------------------

function verProducto(input: z.infer<typeof VerProductoSchema>, ctx: ContextoBot): Ejecucion {
  const sku = input.sku.trim();
  const fichas = [...ctx.fichas.values()];
  const producto =
    fichas.find((p) => p.sku.toLowerCase() === sku.toLowerCase()) ??
    // «sq12d2» o «SQ12 D2»: sin separadores, solo si señala a uno solo.
    (() => {
      const candidatos = fichas.filter((p) => compacto(p.sku) === compacto(sku));
      return candidatos.length === 1 ? candidatos[0] : undefined;
    })();
  if (!producto) {
    return error(
      `No hay un producto a la venta con el código «${sku}». Búsquelo con buscar_productos.`,
    );
  }
  const salida = new Salida();
  return salida.cerrar({
    sku: producto.sku,
    nombre: producto.nombre,
    marca: producto.marca,
    categoria: producto.categoria,
    descripcion: producto.descripcionCorta,
    ...salida.precio(producto, producto.precioAntesCents, true),
    disponibilidad: DISPONIBILIDAD[producto.disponibilidad],
    ficha: producto.specsFicha.map(specTexto),
    nota: "Datos publicados por el fabricante.",
    url: urlDe(producto.slug),
  });
}

// ---------------------------------------------------------------------------
// listar_marcas
// ---------------------------------------------------------------------------

function listarMarcas(input: z.infer<typeof ListarMarcasSchema>, ctx: ContextoBot): Ejecucion {
  const marcas = ordenarMarcas(ctx.marcas);
  if (input.categoria === null) {
    return new Salida().cerrar({
      marcas: marcas.map((m) => ({ nombre: m.nombre, productos: m.cantidadProductos })),
    });
  }
  const categoria = categoriaDe(input.categoria);
  if (!categoria) {
    return error(
      `«${input.categoria}» no es una categoría del sitio. Las categorías son: ${NOMBRES_CATEGORIAS}.`,
    );
  }
  const cuenta = new Map<string, number>();
  for (const p of ctx.productos) {
    if (perteneceACategoria(p, categoria)) cuenta.set(p.marca, (cuenta.get(p.marca) ?? 0) + 1);
  }
  return new Salida().cerrar({
    categoria,
    marcas: marcas
      .filter((m) => cuenta.has(m.nombre))
      .map((m) => ({ nombre: m.nombre, productos: cuenta.get(m.nombre) })),
  });
}

// ---------------------------------------------------------------------------
// compatibilidad_vehiculo
// ---------------------------------------------------------------------------

/** Lo que hay que saber antes de pedirlo (la DMH-A5650BT), como en /buscar y en el chat. */
function conNota(sku: string): { nota?: string } {
  const nota = notaReceptor(sku);
  return nota ? { nota } : {};
}

function compatible(c: ProductoCompatible, ctx: ContextoBot, salida: Salida) {
  const { producto, estado } = c;
  return {
    sku: producto.sku,
    nombre: producto.nombre,
    marca: producto.marca,
    ...salida.precio(producto, ctx.fichas.get(producto.sku)?.precioAntesCents),
    disponibilidad: DISPONIBILIDAD[producto.disponibilidad],
    url: urlDe(producto.slug),
    estado: estado.tipo,
    ...conNota(producto.sku),
    ...(estado.tipo === "con_pieza"
      ? { pieza: { nombre: estado.pieza.nombre, url: urlDe(estado.pieza.slug) } }
      : {}),
  };
}

/**
 * Los que no entraron en la lista: código y cómo entra. Sin ellos el modelo le decía al
 * cliente que un producto que sí cabe «no aparece en la guía».
 */
const losDemas = (lista: readonly ProductoCompatible[]) =>
  lista
    .slice(MAX_PRODUCTOS_POR_GRUPO)
    .map((x) => ({ sku: x.producto.sku, estado: x.estado.tipo, ...conNota(x.producto.sku) }));

const ESTADOS =
  "cabe: entra directo · con_pieza: entra con la pieza indicada · con_accesorios: entra con " +
  "accesorios de instalación · consultar: depende del vehículo, que lo confirme Byron.";

/** El nombre de la lista que es el mismo, sin mirar mayúsculas, acentos, espacios ni guiones. */
const mismoNombre = <T extends { nombre: string }>(lista: readonly T[], escrito: string) =>
  lista.find((o) => compacto(o.nombre) === compacto(escrito));

// El código solo compara nombres: qué modelo de la lista es el del cliente, o si
// ninguno lo es, lo decide el modelo, que ya leyó el mensaje. Interpretarlo aquí
// con listas de palabras hacía que cada arreglo rompiera otra frase.
function compatibilidadVehiculo(
  input: z.infer<typeof CompatibilidadSchema>,
  ctx: ContextoBot,
): Ejecucion {
  const datos = ctx.datosVehiculos;
  const { marcas } = resolverSeleccion(datos.vehiculos, {}).opciones;
  const marca = mismoNombre(marcas, input.marca);
  if (!marca) {
    return new Salida().cerrar({
      noEstaEnLaGuia: true,
      aviso:
        `La guía no trae la marca «${input.marca}». Es solo de carros: para un UTV o una lancha, ` +
        "busque sus equipos con buscar_productos. Si es una de estas marcas con otro nombre, " +
        "llame de nuevo con el de la lista.",
      marcasEnLaGuia: marcas.map((m) => m.nombre),
    });
  }
  const { modelos } = resolverSeleccion(datos.vehiculos, { marca: marca.slug }).opciones;
  // El «Mazda 3» de la guía se llama «Mazda3»: el nombre puede llevar la marca.
  const modelo =
    mismoNombre(modelos, input.modelo) ?? mismoNombre(modelos, `${marca.nombre} ${input.modelo}`);
  if (!modelo) {
    return new Salida().cerrar({
      vehiculo: marca.nombre,
      falta: "modelo",
      noReconocido: input.modelo,
      aviso:
        `«${input.modelo}» no está escrito así en la guía. Si uno de estos es ese mismo carro ` +
        "(un 320i es un Serie 3, un C200 es un Clase C), llame de nuevo con ese nombre. Si " +
        "ninguno lo es, el vehículo NO está en la guía: no use uno parecido (un Corolla Cross no " +
        "es un Corolla) ni le vuelva a preguntar el modelo.",
      opciones: modelos.map((o) => o.nombre),
    });
  }
  const nombre = `${marca.nombre} ${modelo.nombre}`;
  const enLaGuia = generaciones(datos.vehiculos, marca.slug, modelo.slug).map(etiquetaGeneracion);
  if (input.anio === null) {
    return new Salida().cerrar({ vehiculo: nombre, falta: "año", opciones: enLaGuia });
  }
  const sel = { marca: marca.slug, modelo: modelo.slug, anio: input.anio };
  const r = resolverSeleccion(datos.vehiculos, sel);
  if (r.anio === null) {
    return new Salida().cerrar({
      vehiculo: `${nombre} ${input.anio}`,
      noEstaEnLaGuia: true,
      aniosEnLaGuia: enLaGuia,
    });
  }

  let vehiculo = r.vehiculo;
  if (!vehiculo) {
    const { versiones } = r.opciones;
    const version = input.version === null ? null : mismoNombre(versiones, input.version);
    if (!version) {
      return new Salida().cerrar({
        vehiculo: `${nombre} ${r.anio}`,
        ...(input.version === null
          ? {
              falta: "versión",
              aviso:
                "Si el cliente ya dijo cuál de estas es, llame de nuevo con ella en `version`, " +
                "escrita igual. Si no, pregúntesela: no la suponga por lo que quiere comprar.",
            }
          : {
              noEstaEnLaGuia: true,
              versionNoReconocida: input.version,
              aviso:
                "La guía solo trae estas versiones. Si la del cliente es una de ellas, llame de " +
                "nuevo escribiéndola igual. Si no, no se la vuelva a preguntar ni elija otra.",
            }),
        opciones: versiones.map((o) => o.nombre),
      });
    }
    vehiculo = resolverSeleccion(datos.vehiculos, { ...sel, version: version.slug }).vehiculo;
    if (!vehiculo) return error("No se pudo leer esa versión de la guía.");
  }

  const salida = new Salida();
  const c = compatibilidad(vehiculo, datos);
  return salida.cerrar({
    vehiculo: [nombre, r.anio, vehiculo.version].filter(Boolean).join(" "),
    estados: ESTADOS,
    totalReceptores: c.receptores.length,
    receptores: c.receptores
      .slice(0, MAX_PRODUCTOS_POR_GRUPO)
      .map((x) => compatible(x, ctx, salida)),
    tambienCaben: losDemas(c.receptores),
    bocinas: c.grupos.map((g) => ({
      ubicacion: g.ubicacion,
      medidas: g.medidas,
      total: g.bocinas.length,
      productos: g.bocinas.slice(0, MAX_PRODUCTOS_POR_GRUPO).map((x) => compatible(x, ctx, salida)),
      tambienCaben: losDemas(g.bocinas),
      // Con la lista vacía y nada más, el modelo decía que la guía no traía
      // la medida.
      ...(g.bocinas.length === 0
        ? {
            sinProductos: `Aquí van bocinas de ${g.medidas.join(" o ")}, y Sonoro no tiene de esa medida.`,
          }
        : {}),
    })),
  });
}

// ---------------------------------------------------------------------------
// Ejecutor
// ---------------------------------------------------------------------------

function validar<T>(schema: z.ZodType<T>, input: unknown): T | string {
  const r = schema.safeParse(input);
  if (r.success) return r.data;
  return (
    "Datos inválidos: " +
    r.error.issues.map((i) => `${i.path.join(".") || "(entrada)"}: ${i.message}`).join("; ")
  );
}

/**
 * Corre una herramienta con lo que mandó el modelo. Nunca lanza: un nombre
 * desconocido, una entrada inválida o un fallo devuelven `{ error }` y ningún
 * precio. `pasar_a_byron` no se ejecuta aquí: la maneja el agente.
 */
export async function ejecutarHerramienta(
  nombre: string,
  input: unknown,
  ctx: ContextoBot,
): Promise<Ejecucion> {
  try {
    switch (nombre) {
      case "buscar_productos": {
        const v = validar(BuscarSchema, input);
        return typeof v === "string" ? error(v) : buscarProductos(v, ctx);
      }
      case "ver_producto": {
        const v = validar(VerProductoSchema, input);
        return typeof v === "string" ? error(v) : verProducto(v, ctx);
      }
      case "listar_marcas": {
        const v = validar(ListarMarcasSchema, input);
        return typeof v === "string" ? error(v) : listarMarcas(v, ctx);
      }
      case "compatibilidad_vehiculo": {
        const v = validar(CompatibilidadSchema, input);
        return typeof v === "string" ? error(v) : compatibilidadVehiculo(v, ctx);
      }
      case "pasar_a_byron":
        return error("pasar_a_byron la maneja el agente, no el ejecutor de herramientas.");
      default:
        return error(`No existe la herramienta «${String(nombre).slice(0, 60)}».`);
    }
  } catch {
    return error("La herramienta falló. Intente de nuevo o pase el chat a Byron.");
  }
}
