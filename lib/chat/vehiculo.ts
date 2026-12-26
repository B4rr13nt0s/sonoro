// Lee el carro que el cliente escribe en el chat («corolla 2010», «Toyota
// Corolla 2010», «crv») contra los vehículos publicados del selector
// (docs/superpowers/specs/2026-11-06-chat-compatibilidad-design.md, § Cómo
// entiende el carro). Lógica pura: no decide qué falta preguntar —eso lo hace
// resolverSeleccion en respuestaVehiculo.ts—, solo qué nombró.
import { buscar, normalizar, type ProductoBuscable } from "../busqueda/busqueda.ts";
import { sinonimosDe, USO_PALABRAS } from "../busqueda/sinonimos.ts";
import { CATEGORIAS_SITIO } from "../catalog/categorias.ts";
import { compararRelevancia } from "../catalog/orden.ts";
import type { Vehiculo } from "../vehiculos/types.ts";
import type { Seleccion } from "../vehiculos/url.ts";

/**
 * Frases que preguntan por el carro aunque no lo nombren. Normalizadas, y
 * sin el «qué» o el «cuál»: «qué tamaño de bocina LE CABE a mi Civic».
 */
export const FRASES_VEHICULO: readonly string[] = [
  "le queda",
  "le quedan",
  "le cabe",
  "le caben",
  "cabe en",
  "caben en",
];

const ANIO_MINIMO = 1940;

// Modelos que casi nunca nombran el carro (siglas y palabras corrientes como
// «van» o «amigo»): cuentan solo con marca, año, una frase de vehículo, «mi …»
// o «un …», «para la …», «carro», o si son lo único escrito.
const MODELOS_SOLO_CON_CONTEXTO: ReadonlySet<string> = new Set(
  "baja cc gl tt dl xt gf van amigo previa caballero escape hombre paseo".split(" "),
);
const PRESENTA_UN_CARRO = new Set(["mi", "un"]);

// Los demás cuentan como carro salvo que la palabra de antes diga que es otra
// cosa: «una fiesta», «luces neon», «con echo», «cable por metro». Un número
// («12 volt») vale para todos ellos.
const ANTES_DE_OTRA_COSA: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries({
    volt: [],
    fiesta: ["una", "la", "las", "de", "para", "en"],
    echo: ["con", "sin", "efecto"],
    neon: ["luces", "luz", "con", "color", "tira", "tiras", "en"],
    golf: [],
    metro: ["por", "el", "cada", "un", "al"],
    express: ["envio", "envios", "entrega"],
  }).map(([modelo, antes]) => [modelo, new Set(antes)]),
);
// Con esta palabra detrás el nombre es de OTRO carro, que la guía no trae: el
// Corolla Cross no es un Corolla. Por el nombre sin separadores.
const OTRO_CARRO: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries({
    corolla: ["cross"],
    yaris: ["cross"],
    landcruiser: ["prado"],
    prius: ["c", "v"],
    eclipse: ["cross"],
    bronco: ["sport"],
    rogue: ["sport"],
    rangerover: ["sport", "evoque", "velar"],
    cooper: ["countryman", "clubman", "paceman"],
  }).map(([modelo, detras]) => [modelo, new Set(detras)]),
);
const CARRITO = new Set(["carro", "carrito", "carritos"]);

const tieneFrase = (escrito: readonly string[]) =>
  FRASES_VEHICULO.some((frase) => contiene(escrito, frase.split(" ")));

/** ¿Con la sigla o la palabra rara se está hablando de un carro? */
function seDiceComoCarro(escrito: readonly string[], modelo: readonly string[]): boolean {
  if (escrito.length === modelo.length || tieneFrase(escrito)) return true;
  if (escrito.some((p) => p === "carro" || p === "camioneta" || p === "vehiculo")) return true;
  const i = escrito.indexOf(modelo[0]);
  const antes = escrito[i - 1] ?? "";
  // «radio para la Escape»: sin el «para», «el amigo» o «la previa» son otra cosa.
  if (escrito[i - 2] === "para" && ["el", "la", "una"].includes(antes)) return true;
  // «Radio para Escape»: nadie pide nada «para escape» de otra forma.
  if (antes === "para" && modelo[0] === "escape") return true;
  return PRESENTA_UN_CARRO.has(antes);
}

/** ¿La palabra de antes dice que esto no es el carro? */
function esOtraCosa(escrito: readonly string[], modelo: readonly string[]): boolean {
  const antesDeOtraCosa = ANTES_DE_OTRA_COSA.get(modelo.join(" "));
  if (!antesDeOtraCosa || tieneFrase(escrito)) return false;
  const i = escrito.indexOf(modelo[0]);
  const antes = escrito[i - 1] ?? "";
  if (/^\d{1,3}$/.test(antes)) return true;
  // El carrito de golf.
  if (modelo[0] === "golf" && antes === "de" && CARRITO.has(escrito[i - 2] ?? "")) return true;
  return antesDeOtraCosa.has(antes);
}

/** Sin acentos ni mayúsculas, y cualquier separador como un espacio: «CR-V» es «cr v». */
function clave(texto: string): string {
  return normalizar(texto)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function palabras(texto: string): string[] {
  const c = clave(texto);
  return c === "" ? [] : c.split(" ");
}

/** ¿La secuencia `buscada` aparece entera, palabra por palabra, en `texto`? */
function contiene(texto: readonly string[], buscada: readonly string[]): boolean {
  if (buscada.length === 0) return false;
  for (let i = 0; i + buscada.length <= texto.length; i += 1) {
    if (buscada.every((p, j) => texto[i + j] === p)) return true;
  }
  return false;
}

/** El nombre sin separadores («crv», «rav4») igual a una palabra o a dos seguidas («rav 4»). */
function contieneCompacto(texto: readonly string[], compacto: string): boolean {
  for (let i = 0; i < texto.length; i += 1) {
    if (texto[i] === compacto) return true;
    if (i + 1 < texto.length && texto[i] + texto[i + 1] === compacto) return true;
  }
  return false;
}

interface Modelo {
  marcaSlug: string;
  modeloSlug: string;
  palabrasModelo: string[];
  compacto: string;
  palabrasMarca: string[];
}

function modelosDe(vehiculos: readonly Vehiculo[]): Modelo[] {
  const vistos = new Map<string, Modelo>();
  for (const v of vehiculos) {
    const llave = `${v.marcaSlug}/${v.modeloSlug}`;
    if (vistos.has(llave)) continue;
    const palabrasModelo = palabras(v.modelo);
    vistos.set(llave, {
      marcaSlug: v.marcaSlug,
      modeloSlug: v.modeloSlug,
      palabrasModelo,
      compacto: palabrasModelo.join(""),
      palabrasMarca: palabras(v.marca),
    });
  }
  return [...vistos.values()];
}

/** La palabra que hace de este modelo otro carro («cross» tras «corolla»), si la hay. */
function loHaceOtroCarro(texto: readonly string[], m: Modelo): string | null {
  const detras = OTRO_CARRO.get(m.compacto);
  if (!detras) return null;
  for (let i = 0; i < texto.length; i += 1) {
    for (let largo = 1; largo <= m.palabrasModelo.length; largo += 1) {
      if (texto.slice(i, i + largo).join("") !== m.compacto) continue;
      const siguiente = texto[i + largo] ?? "";
      if (detras.has(siguiente)) return siguiente;
    }
  }
  return null;
}

/**
 * Un carro que la guía no trae y cuyo nombre empieza como uno que sí
 * («Corolla Cross»): cómo se llama y de qué marca es.
 */
export function carroParecido(
  texto: string,
  vehiculos: readonly Vehiculo[],
): { marca: string; nombre: string } | null {
  const escrito = palabras(texto);
  for (const m of modelosDe(vehiculos)) {
    const detras = loHaceOtroCarro(escrito, m);
    if (detras) return { marca: m.marcaSlug, nombre: [...m.palabrasModelo, detras].join(" ") };
  }
  return null;
}

/** Lo que sigue a un número que es potencia, no año: «2000 w», «1200 rms». */
const UNIDADES_POTENCIA = new Set(["w", "watt", "watts", "vatios", "rms", "wrms"]);

function leerAnio(texto: readonly string[], anioActual: number): number | undefined {
  for (const [i, p] of texto.entries()) {
    if (!/^\d{4}$/.test(p)) continue;
    if (UNIDADES_POTENCIA.has(texto[i + 1] ?? "")) continue;
    const anio = Number(p);
    if (anio >= ANIO_MINIMO && anio <= anioActual + 1) return anio;
  }
  return undefined;
}

// Lo que se puede decir además del número al contestar «¿De qué año es?»:
// «2010», «del 2010», «es 2010», «año 2010», «modelo 2010».
const RELLENO_DE_ANIO = new Set([
  ...["del", "de", "es", "ano", "modelo", "un", "el"],
  ...["por", "favor", "porfa", "porfavor", "muchas", "gracias"],
]);

/**
 * El año, si lo escrito es SOLO un año (con o sin «del», «año»…). Es la
 * respuesta a «¿De qué año es tu Toyota Corolla?»: un número suelto no es
 * ninguna otra cosa mientras esa pregunta está pendiente.
 */
export function anioSolo(
  texto: string,
  anioActual: number = new Date().getFullYear(),
): number | undefined {
  const escrito = palabras(texto).filter((p) => !RELLENO_DE_ANIO.has(p));
  return escrito.length === 1 ? leerAnio(escrito, anioActual) : undefined;
}

/**
 * ¿Escribió la marca de este modelo? Entera, o con una de sus palabras largas:
 * «mercedes» por «Mercedes-Benz».
 */
function nombraMarca(escrito: readonly string[], m: Modelo): boolean {
  return (
    contiene(escrito, m.palabrasMarca) ||
    m.palabrasMarca.some((p) => p.length >= 5 && escrito.includes(p))
  );
}

/** Los modelos cuyo nombre aparece en lo escrito. */
function candidatosDe(
  escrito: readonly string[],
  modelos: readonly Modelo[],
  ambiguos: ReadonlySet<string>,
  anio: number | undefined,
): Modelo[] {
  return modelos.filter((m) => {
    const calza = contiene(escrito, m.palabrasModelo) || contieneCompacto(escrito, m.compacto);
    if (!calza || loHaceOtroCarro(escrito, m)) return false;
    const marcaEscrita = nombraMarca(escrito, m);
    if (anio === undefined && !marcaEscrita) {
      const soloConContexto = MODELOS_SOLO_CON_CONTEXTO.has(m.compacto);
      if (soloConContexto && !seDiceComoCarro(escrito, m.palabrasModelo)) return false;
      if (esOtraCosa(escrito, m.palabrasModelo)) return false;
    }
    // Un nombre que también es un producto («fit») necesita marca o año.
    if (ambiguos.has(m.modeloSlug) && anio === undefined && !marcaEscrita) return false;
    // Un modelo que es solo un número («80», «911», «4000») necesita su marca:
    // sin ella, «bocinas de 80 watts» o «bocinas 90 db» abrían «Audi 80».
    return !/^\d+$/.test(m.compacto) || marcaEscrita;
  });
}

const loTuvo = (m: Modelo, anio: number, vehiculos: readonly Vehiculo[]): boolean =>
  vehiculos.some(
    (v) =>
      v.marcaSlug === m.marcaSlug &&
      v.modeloSlug === m.modeloSlug &&
      v.desde <= anio &&
      anio <= v.hasta,
  );

/** Los de nombre más largo: «cr v» antes que «v». */
function losMasLargos(candidatos: readonly Modelo[]): Modelo[] {
  const largo = Math.max(...candidatos.map((m) => m.compacto.length));
  return candidatos.filter((m) => m.compacto.length === largo);
}

/**
 * De los modelos cuyo nombre aparece en lo escrito, el que el cliente quiso
 * decir: el de la marca que escribió, y entre esos el de nombre más largo
 * («cr v» antes que «v»). Un mismo nombre en varias marcas («lancer»: Dodge y
 * Mitsubishi) sin marca escrita lo decide el año —el único que lo tuvo en
 * producción—; si tampoco, ninguno: elegir el primero del libro respondía la
 * compatibilidad de OTRO carro («mercedes sprinter» daba el Sprinter de Dodge).
 */
function elegirModelo(
  candidatos: readonly Modelo[],
  escrito: readonly string[],
  vehiculos: readonly Vehiculo[],
  anio: number | undefined,
): Modelo | null {
  if (candidatos.length === 0) return null;
  const conMarca = candidatos.filter((m) => nombraMarca(escrito, m));
  const grupo = losMasLargos(conMarca.length > 0 ? conMarca : candidatos);
  if (new Set(grupo.map((m) => m.marcaSlug)).size === 1) return grupo[0];
  if (anio === undefined) return null;
  const queLoTuvieron = grupo.filter((m) => loTuvo(m, anio, vehiculos));
  return queLoTuvieron.length === 1 ? queLoTuvieron[0] : null;
}

/**
 * Las marcas entre las que duda un nombre de modelo escrito sin marca
 * («Sprinter 2008»: Dodge o Mercedes-Benz), cuando ni el año lo decide; las
 * que lo tuvieron ese año, si alguna. `null` si no hay duda, o si se escribió
 * una marca que no lo hace.
 */
export function marcasEnDuda(
  texto: string,
  vehiculos: readonly Vehiculo[],
  ambiguos: ReadonlySet<string>,
  anioActual: number = new Date().getFullYear(),
): { modelo: string; marcas: string[] } | null {
  const escrito = palabras(texto);
  const anio = leerAnio(escrito, anioActual);
  const modelos = modelosDe(vehiculos);
  const candidatos = candidatosDe(escrito, modelos, ambiguos, anio);
  if (candidatos.length === 0 || modelos.some((m) => nombraMarca(escrito, m))) return null;
  if (elegirModelo(candidatos, escrito, vehiculos, anio)) return null;
  const grupo = losMasLargos(candidatos);
  const delAnio = anio === undefined ? grupo : grupo.filter((m) => loTuvo(m, anio, vehiculos));
  const filas = (delAnio.length > 0 ? delAnio : grupo).flatMap(
    (m) =>
      vehiculos.find((v) => v.marcaSlug === m.marcaSlug && v.modeloSlug === m.modeloSlug) ?? [],
  );
  return filas.length === 0 ? null : { modelo: filas[0].modelo, marcas: filas.map((v) => v.marca) };
}

/**
 * La marca, el modelo y el año que el texto nombra, como slugs del selector.
 * `null` si no nombra ni una marca ni un modelo de la lista. El año es el
 * ESCRITO: si ese modelo no lo tiene, resolverSeleccion lo deja fuera y la
 * respuesta lo dice.
 */
export function leerVehiculo(
  texto: string,
  vehiculos: readonly Vehiculo[],
  ambiguos: ReadonlySet<string>,
  anioActual: number = new Date().getFullYear(),
): Seleccion | null {
  if (esUtv(texto)) return null;
  const escrito = palabras(texto);
  if (escrito.length === 0) return null;
  const anio = leerAnio(escrito, anioActual);
  const modelos = modelosDe(vehiculos);
  const conAnio = (sel: Seleccion): Seleccion => (anio === undefined ? sel : { ...sel, anio });

  const candidatos = candidatosDe(escrito, modelos, ambiguos, anio);
  const elegido = elegirModelo(candidatos, escrito, vehiculos, anio);
  if (elegido) return conAnio({ marca: elegido.marcaSlug, modelo: elegido.modeloSlug });
  // Un nombre compartido por varias marcas («pickup», «lancer») que ni la
  // marca ni el año deciden no es ningún carro todavía: sin marca, la
  // respuesta la pregunta o la búsqueda sigue su camino.
  if (candidatos.length > 0) return null;

  // Con la misma regla que `elegirModelo`: «mercedes 2010» nombra a
  // «Mercedes-Benz» con una de sus palabras largas, no con la marca entera.
  const marca = modelos.find((m) => nombraMarca(escrito, m));
  if (!marca) {
    // «Corolla Cross 2022»: es un Toyota, aunque la guía no traiga ese modelo.
    const parecido = carroParecido(texto, vehiculos);
    return parecido ? conAnio({ marca: parecido.marca }) : null;
  }
  // Una marca que también es parte de un producto («Mini» en «Convertidor
  // SYNCLINK Mini LOC») necesita un año, como los modelos ambiguos: sin él, el
  // nombre completo de un producto abría «¿Qué modelo de Mini?».
  if (ambiguos.has(llaveMarca(marca.marcaSlug)) && anio === undefined) return null;
  return conAnio({ marca: marca.marcaSlug });
}

// Las categorías que la compatibilidad no cubre: solo hay datos de receptores
// y bocinas. «Amplificador para mi Corolla» busca amplificadores.
const RAICES_OTRAS = new Set(
  CATEGORIAS_SITIO.filter((c) => c.nombre !== "Receptores" && c.nombre !== "Bocinas").map((c) =>
    clave(c.nombre).replace(/(es|s)$/, ""),
  ),
);

function nombraOtraCategoria(palabra: string): boolean {
  const raiz = palabra.replace(/(es|s)$/, "");
  if (RAICES_OTRAS.has(raiz) || RAICES_OTRAS.has(palabra)) return true;
  const sinonimos = sinonimosDe(palabra);
  return sinonimos.some((s) => RAICES_OTRAS.has(clave(s)));
}

// Vehículos recreativos que comparten nombre con un carro («Can-Am Maverick»
// con Ford Maverick, «Polaris Ranger» con Ford Ranger). La guía no los trae.
const NOMBRES_UTV = ["can am", "canam", "polaris", "maverick x3"];

export function esUtv(texto: string): boolean {
  const escrito = palabras(texto);
  return NOMBRES_UTV.some((nombre) => contiene(escrito, nombre.split(" ")));
}

/**
 * ¿El texto no es de compatibilidad aunque nombre un carro? Si nombra otra
 * categoría del sitio («amplificador», «sub») o un uso que no es carro
 * («lancha», «utv»): la lista de vehículos solo trae carros, y sus datos solo
 * receptores y bocinas. Esos textos siguen como búsqueda.
 */
export function excluyeVehiculo(texto: string): boolean {
  if (esUtv(texto)) return true;
  return palabras(texto).some((p) => {
    const uso = Object.hasOwn(USO_PALABRAS, p) ? USO_PALABRAS[p] : undefined;
    return (uso !== undefined && uso !== "carro") || nombraOtraCategoria(p);
  });
}

/** ¿Pregunta qué le queda a un carro, lo nombre o no? */
export function tieneFraseVehiculo(texto: string): boolean {
  const escrito = palabras(texto);
  return FRASES_VEHICULO.some((frase) => contiene(escrito, frase.split(" ")));
}

/** La llave de una MARCA en el conjunto de ambiguos: no choca con el slug de un modelo. */
function llaveMarca(marcaSlug: string): string {
  return `marca:${marcaSlug}`;
}

/**
 * Los modelos y las marcas que, escritos solos, pueden ser un producto: su nombre, buscado
 * en el catálogo del chat, trae resultados exactos («Fit»). Esos piden marca
 * o año para contar como vehículo.
 */
export function nombresAmbiguos(
  vehiculos: readonly Vehiculo[],
  productos: readonly ProductoBuscable[],
): Set<string> {
  const ambiguos = new Set<string>();
  if (productos.length === 0) return ambiguos;
  for (const m of modelosDe(vehiculos)) {
    const v = vehiculos.find((x) => x.modeloSlug === m.modeloSlug);
    if (!v) continue;
    const resultado = buscar(productos, normalizar(v.modelo), compararRelevancia, {
      soloExacta: true,
    });
    if (resultado.modo === "exacta" && resultado.productos.length > 0) ambiguos.add(m.modeloSlug);
  }
  const marcas = new Map(vehiculos.map((v) => [v.marcaSlug, v.marca]));
  for (const [slug, nombre] of marcas) {
    const resultado = buscar(productos, normalizar(nombre), compararRelevancia, {
      soloExacta: true,
    });
    if (resultado.modo === "exacta" && resultado.productos.length > 0) {
      ambiguos.add(llaveMarca(slug));
    }
  }
  return ambiguos;
}

export interface Generacion {
  desde: number;
  hasta: number;
}

/** Los rangos de años del libro para un modelo, distintos, del más nuevo al más viejo. */
export function generaciones(
  vehiculos: readonly Vehiculo[],
  marcaSlug: string,
  modeloSlug: string,
): Generacion[] {
  const rangos = new Map<string, Generacion>();
  for (const v of vehiculos) {
    if (v.marcaSlug !== marcaSlug || v.modeloSlug !== modeloSlug) continue;
    rangos.set(`${v.desde}-${v.hasta}`, { desde: v.desde, hasta: v.hasta });
  }
  return [...rangos.values()].sort((a, b) => b.desde - a.desde || b.hasta - a.hasta);
}

export function etiquetaGeneracion(g: Generacion): string {
  return g.desde === g.hasta ? String(g.desde) : `${g.desde}–${g.hasta}`;
}
