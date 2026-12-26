// Acotar una búsqueda amplia con lo que traen sus propios resultados:
// categoría, medida o canales, marca y tramos de precio. Lógica pura, como
// busqueda.ts, para probarla con `node --test` y compartirla entre el chat y
// /buscar. Los botones salen SOLO de los datos de los resultados: nada de «lo
// más vendido» ni «recomendado» (CLAUDE.md § reglas 2).
import { CATEGORIAS_SITIO, perteneceACategoria } from "../catalog/categorias.ts";
import { ordenarMarcas } from "../catalog/marcas.ts";
import { formatQ } from "../format/precio.ts";
import type { ProductoBuscable } from "./busqueda.ts";
import { medidasComercialesDe } from "./sinonimos.ts";

/**
 * Lo que se eligió para acotar. El precio va en centavos; `min` no incluye y
 * `max` sí, salvo que `minIncluye` o `maxExcluye` digan lo contrario («al menos
 * 2,000», «menos de 2,000», escritos como seguimiento en el chat).
 */
export type Acote =
  | { campo: "categoria"; slug: string }
  | { campo: "medida"; pulgadas: number }
  | { campo: "canales"; canales: number }
  | { campo: "marca"; slug: string }
  | { campo: "precio"; min?: number; max?: number; minIncluye?: true; maxExcluye?: true }
  // Solo lo disponible. No sale como botón: entra por un seguimiento del
  // chat («los disponibles»).
  | { campo: "disponibilidad" };

export interface OpcionAcote {
  acote: Acote;
  etiqueta: string;
  cantidad: number;
}

export interface GrupoAcote {
  campo: Acote["campo"];
  titulo: string;
  opciones: OpcionAcote[];
}

type Marca = { nombre: string; slug: string };

/** Más de esto en un grupo no cabe en una fila del chat: van los que más productos tienen. */
export const MAX_OPCIONES_POR_GRUPO = 6;

/** Con menos resultados, partir en tercios deja tramos de uno o dos productos. */
const MIN_PARA_PRECIO = 6;

export function etiquetaCanales(canales: number): string {
  return `${canales} ${canales === 1 ? "canal" : "canales"}`;
}

function etiquetaPrecio(min: number | undefined, max: number | undefined): string {
  if (min === undefined) return `Hasta ${formatQ(max ?? 0)}`;
  if (max === undefined) return `Más de ${formatQ(min)}`;
  return `${formatQ(min)} a ${formatQ(max)}`;
}

/** Si el producto es de esa medida: «6 pulgadas» son las de 6.5", como en la búsqueda. */
export function esDeMedida(producto: Pick<ProductoBuscable, "pulgadas">, medida: number): boolean {
  return (
    producto.pulgadas === medida ||
    medidasComercialesDe(`${medida}"`).includes(`${producto.pulgadas}"`)
  );
}

function cumple(producto: ProductoBuscable, acote: Acote, marcas: readonly Marca[]): boolean {
  switch (acote.campo) {
    case "categoria": {
      const categoria = CATEGORIAS_SITIO.find((c) => c.slug === acote.slug);
      return !!categoria && perteneceACategoria(producto, categoria.nombre);
    }
    case "medida":
      return esDeMedida(producto, acote.pulgadas);
    case "canales":
      return producto.canales === acote.canales;
    case "marca":
      return marcas.find((m) => m.slug === acote.slug)?.nombre === producto.marca;
    case "precio":
      return entraEnPrecio(producto.precioCents, acote);
    case "disponibilidad":
      return producto.disponibilidad === "disponible";
  }
}

/** Los productos que cumplen todos los acotes. */
export function aplicarAcotes(
  productos: readonly ProductoBuscable[],
  acotes: readonly Acote[],
  marcas: readonly Marca[],
): ProductoBuscable[] {
  return productos.filter((p) => acotes.every((a) => cumple(p, a, marcas)));
}

/** Un acote dicho en palabras, para «Filtros de tu búsqueda: …». */
export function describirAcote(acote: Acote, marcas: readonly Marca[]): string {
  switch (acote.campo) {
    case "categoria":
      return CATEGORIAS_SITIO.find((c) => c.slug === acote.slug)?.nombre ?? acote.slug;
    case "medida":
      return `${acote.pulgadas}"`;
    case "canales":
      return etiquetaCanales(acote.canales);
    case "marca":
      return marcas.find((m) => m.slug === acote.slug)?.nombre ?? acote.slug;
    case "precio":
      return acote.min === undefined
        ? `Precio ${acote.maxExcluye ? "menos de" : "hasta"} ${formatQ(acote.max ?? 0)}`
        : acote.max === undefined
          ? `Precio ${acote.minIncluye ? "desde" : "más de"} ${formatQ(acote.min)}`
          : `Precio de ${formatQ(acote.min)} a ${formatQ(acote.max)}`;
    case "disponibilidad":
      return "Disponibles";
  }
}

/** Cuenta los valores de un número y se queda con los `max` que más productos tienen, de menor a mayor. */
function valoresMasComunes(
  numeros: readonly (number | undefined)[],
  max: number,
): [number, number][] {
  const conteo = new Map<number, number>();
  for (const n of numeros) if (n !== undefined) conteo.set(n, (conteo.get(n) ?? 0) + 1);
  return [...conteo.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .slice(0, max)
    .sort((a, b) => a[0] - b[0]);
}

/** Las medidas de los resultados, con cuántos hay de cada una (para el selector de /buscar). */
export function medidasDe(
  productos: readonly ProductoBuscable[],
  max = MAX_OPCIONES_POR_GRUPO,
): [number, number][] {
  return valoresMasComunes(
    productos.map((p) => p.pulgadas),
    max,
  );
}

/** Los canales de los resultados, con cuántos hay de cada uno. */
export function canalesDe(
  productos: readonly ProductoBuscable[],
  max = MAX_OPCIONES_POR_GRUPO,
): [number, number][] {
  return valoresMasComunes(
    productos.map((p) => p.canales),
    max,
  );
}

/**
 * Tres tramos que parten los resultados en tercios por precio. Los límites
 * son precios REALES de esos productos —el del tercio y el de los dos
 * tercios—, no montos redondos inventados. Un tramo vacío no se ofrece.
 */
function tramosDePrecio(productos: readonly ProductoBuscable[]): OpcionAcote[] {
  if (productos.length < MIN_PARA_PRECIO) return [];
  const precios = productos.map((p) => p.precioCents).sort((a, b) => a - b);
  const primero = precios[Math.floor(precios.length / 3) - 1];
  const segundo = precios[Math.floor((precios.length * 2) / 3) - 1];
  const tramos: { min?: number; max?: number }[] =
    primero < segundo
      ? [{ max: primero }, { min: primero, max: segundo }, { min: segundo }]
      : [{ max: primero }, { min: primero }];
  const opciones: OpcionAcote[] = [];
  for (const { min, max } of tramos) {
    const acote: Acote = {
      campo: "precio",
      ...(min !== undefined ? { min } : {}),
      ...(max !== undefined ? { max } : {}),
    };
    const cantidad = productos.filter((p) => cumple(p, acote, [])).length;
    if (cantidad > 0) opciones.push({ acote, etiqueta: etiquetaPrecio(min, max), cantidad });
  }
  return opciones.length >= 2 ? opciones : [];
}

/**
 * Los grupos para acotar `productos`, en orden: categoría, medida, canales,
 * marca, precio. Un grupo sale solo con dos valores o más: un botón que no
 * cambia nada no acota. Los campos de `elegidos` ya se acotaron y no vuelven.
 */
export function gruposDeAcote(
  productos: readonly ProductoBuscable[],
  marcas: readonly Marca[],
  elegidos: readonly Acote["campo"][] = [],
): GrupoAcote[] {
  const grupos: GrupoAcote[] = [];
  const agregar = (campo: Acote["campo"], titulo: string, opciones: OpcionAcote[]) => {
    if (!elegidos.includes(campo) && opciones.length >= 2) grupos.push({ campo, titulo, opciones });
  };

  // Las categorías del sitio, en el orden del nav: un Sistema cuenta en sus
  // secundarias, como en los listados, y «Sistemas» no es opción.
  agregar(
    "categoria",
    "Categoría",
    CATEGORIAS_SITIO.map((c) => ({
      acote: { campo: "categoria" as const, slug: c.slug },
      etiqueta: c.nombre,
      cantidad: productos.filter((p) => perteneceACategoria(p, c.nombre)).length,
    }))
      .filter((o) => o.cantidad > 0)
      .sort((a, b) => b.cantidad - a.cantidad)
      .slice(0, MAX_OPCIONES_POR_GRUPO),
  );

  agregar(
    "medida",
    "Medida",
    medidasDe(productos).map(([pulgadas, cantidad]) => ({
      acote: { campo: "medida", pulgadas },
      etiqueta: `${pulgadas}"`,
      cantidad,
    })),
  );

  agregar(
    "canales",
    "Canales",
    canalesDe(productos).map(([canales, cantidad]) => ({
      acote: { campo: "canales", canales },
      etiqueta: etiquetaCanales(canales),
      cantidad,
    })),
  );

  const porMarca = new Map<string, number>();
  for (const p of productos) porMarca.set(p.marca, (porMarca.get(p.marca) ?? 0) + 1);
  const masComunes = marcas
    .filter((m) => porMarca.has(m.nombre))
    .sort((a, b) => (porMarca.get(b.nombre) ?? 0) - (porMarca.get(a.nombre) ?? 0))
    .slice(0, MAX_OPCIONES_POR_GRUPO);
  agregar(
    "marca",
    "Marca",
    ordenarMarcas(masComunes).map((m) => ({
      acote: { campo: "marca", slug: m.slug },
      etiqueta: m.nombre,
      cantidad: porMarca.get(m.nombre) ?? 0,
    })),
  );

  agregar("precio", "Precio", tramosDePrecio(productos));
  return grupos;
}

/** El id de opción del chat para un acote: `acotar:medida:12`, `acotar:precio:149500-319500`. */
export function idDeAcote(acote: Acote): `acotar:${string}` {
  switch (acote.campo) {
    case "categoria":
    case "marca":
      return `acotar:${acote.campo}:${acote.slug}`;
    case "medida":
      return `acotar:medida:${acote.pulgadas}`;
    case "canales":
      return `acotar:canales:${acote.canales}`;
    case "precio":
      return `acotar:precio:${acote.min ?? ""}-${acote.max ?? ""}`;
    case "disponibilidad":
      return "acotar:disponibilidad:si";
  }
}

/** Lo contrario de `idDeAcote`; `null` si el id no es uno. */
export function acoteDeId(id: string): Acote | null {
  if (id === "acotar:disponibilidad:si") return { campo: "disponibilidad" };
  const m = /^acotar:(categoria|marca|medida|canales|precio):(.+)$/.exec(id);
  if (!m) return null;
  const [, campo, valor] = m;
  if (campo === "categoria" || campo === "marca") return { campo, slug: valor };
  if (campo === "precio") {
    const r = /^(\d*)-(\d*)$/.exec(valor);
    if (!r || (!r[1] && !r[2])) return null;
    return {
      campo,
      ...(r[1] ? { min: Number(r[1]) } : {}),
      ...(r[2] ? { max: Number(r[2]) } : {}),
    };
  }
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return null;
  return campo === "medida" ? { campo, pulgadas: n } : { campo: "canales", canales: n };
}

/**
 * Cuando ningún producto de `lista` trae `valor` en ese campo: los de valor
 * más cercano por debajo y por encima, primero el lado más cercano. `null` si
 * alguno lo trae, o si ninguno trae el campo.
 */
export function cercanosEnLista(
  lista: readonly ProductoBuscable[],
  campo: "medida" | "canales",
  valor: number,
): { productos: ProductoBuscable[]; valores: number[] } | null {
  const de = (p: ProductoBuscable) => (campo === "medida" ? p.pulgadas : p.canales);
  const valores = lista.map(de).filter((v): v is number => v !== undefined);
  if (valores.length === 0 || valores.includes(valor)) return null;
  const abajo = Math.max(...valores.filter((v) => v < valor));
  const arriba = Math.min(...valores.filter((v) => v > valor));
  const elegidos = [abajo, arriba].filter(Number.isFinite);
  const distancia = (v: number) => Math.abs(v - valor);
  const productos = lista
    .filter((p) => elegidos.includes(de(p) ?? NaN))
    .map((p, i) => ({ p, i }))
    // Estable: dentro de un mismo valor, el orden en que venía la lista.
    .sort((a, b) => distancia(de(a.p) ?? 0) - distancia(de(b.p) ?? 0) || a.i - b.i)
    .map(({ p }) => p);
  return { productos, valores: elegidos.sort((a, b) => a - b) };
}

type AcotePrecio = Extract<Acote, { campo: "precio" }>;

/**
 * El tramo de precio en la dirección, en quetzales: `800-1500`, `-1500`,
 * `800-`. Una «i» detrás del mínimo lo incluye y una «x» detrás del máximo lo
 * excluye, que es lo contrario de lo normal (ver `Acote`).
 */
export function precioAUrl(a: AcotePrecio): string {
  const min = a.min !== undefined ? `${a.min / 100}${a.minIncluye ? "i" : ""}` : "";
  const max = a.max !== undefined ? `${a.max / 100}${a.maxExcluye ? "x" : ""}` : "";
  return `${min}-${max}`;
}

/** Lo contrario de `precioAUrl`; `null` si no se reconoce: no filtra. */
export function leerPrecio(valor: string | null): AcotePrecio | null {
  const m = /^(?:(\d{1,7}(?:\.\d{1,2})?)(i?))?-(?:(\d{1,7}(?:\.\d{1,2})?)(x?))?$/.exec(valor ?? "");
  if (!m || (!m[1] && !m[3])) return null;
  return {
    campo: "precio",
    ...(m[1] ? { min: Math.round(Number(m[1]) * 100) } : {}),
    ...(m[3] ? { max: Math.round(Number(m[3]) * 100) } : {}),
    ...(m[2] ? { minIncluye: true as const } : {}),
    ...(m[4] ? { maxExcluye: true as const } : {}),
  };
}

/** Si un precio en centavos entra en el tramo. */
export function entraEnPrecio(precioCents: number, a: AcotePrecio): boolean {
  return (
    (a.min === undefined || precioCents > a.min || (!!a.minIncluye && precioCents === a.min)) &&
    (a.max === undefined || precioCents < a.max || (!a.maxExcluye && precioCents === a.max))
  );
}

/**
 * El enlace a /buscar con lo mismo acotado, todo como parámetros. El precio iba
 * pegado al texto («subwoofer mas de Q800 hasta Q1500») y se mezclaba con lo
 * escrito: «bocinas menos de 2000» y un tramo eran dos topes distintos.
 */
export function hrefAcotado(
  visible: string,
  acotes: readonly Acote[],
  marcas: readonly Marca[],
  orden?: "precio_asc" | "precio_desc",
): string {
  const params = new URLSearchParams();
  let q = visible;
  // /buscar no muestra nada sin «q». Si lo escrito era solo una marca que ya se
  // cambió o se quitó, la consulta sale de lo acotado; sin nada, es el catálogo.
  if (q.trim() === "") {
    const deQue = (["marca", "categoria", "medida", "canales", "precio"] as const)
      .map((campo) => acotes.find((a) => a.campo === campo))
      .find(Boolean);
    if (!deQue) return "/catalogo";
    q = describirAcote(deQue, marcas);
  }
  params.set("q", q);
  for (const a of acotes) {
    if (a.campo === "categoria") params.set("categoria", describirAcote(a, marcas));
    if (a.campo === "marca") params.set("marca", describirAcote(a, marcas));
    if (a.campo === "medida") params.set("medida", String(a.pulgadas));
    if (a.campo === "canales") params.set("canales", String(a.canales));
    if (a.campo === "precio") params.set("precio", precioAUrl(a));
    if (a.campo === "disponibilidad") params.set("disp", "disponible");
  }
  if (orden) params.set("orden", orden);
  return `/buscar?${params}`;
}
