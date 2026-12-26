// Freno de slugs del proceso «Publicar catálogo». Un slug publicado nunca
// cambia sin su 301 (CLAUDE.md § Mantenimiento del catálogo); el importador
// solo lo alerta, y el proceso no puede escribir la redirección, así que frena.

import { MARCAS_ESCRITAS } from "../../lib/busqueda/sinonimos.ts";
import { slugificar } from "../slug.ts";

const CONOCIDAS = new Set(Object.values(MARCAS_ESCRITAS).map(slugificar));

export type ProductoSlug = { sku: string; slug: string; nombre: string };
export type ProductoMarca = { sku: string; marca: string; activo: boolean };
export type SlugCambiado = { sku: string; nombre: string; antes: string; despues: string };

// `redirigidos`: slugs viejos que ya tienen una redirección /producto/<slug>.
export function slugsSinRedireccion(
  antes: ProductoSlug[],
  despues: ProductoSlug[],
  redirigidos: ReadonlySet<string>,
): SlugCambiado[] {
  const previo = new Map(antes.map((p) => [p.sku, p.slug]));
  return despues.flatMap((p) => {
    const viejo = previo.get(p.sku);
    return viejo !== undefined && viejo !== p.slug && !redirigidos.has(viejo)
      ? [{ sku: p.sku, nombre: p.nombre, antes: viejo, despues: p.slug }]
      : [];
  });
}

/**
 * Marcas publicadas que se renombraron: sus productos llevan ahora otra marca y
 * la página vieja, /marcas/<slug>, daría 404 sin una redirección. Una marca que
 * solo dejó de tener productos activos no cuenta: no se renombró. Tampoco una que
 * el código no conoce (`MARCAS_ESCRITAS`): es un nombre mal escrito que alcanzó
 * a salir, y exigir su 301 impedía corregirlo desde el libro.
 */
export function marcasSinRedireccion(
  antes: ProductoMarca[],
  despues: ProductoMarca[],
  redirigidas: ReadonlySet<string>,
): { antes: string; despues: string }[] {
  const siguen = new Set(despues.filter((p) => p.activo).map((p) => slugificar(p.marca)));
  const nuevaPorSku = new Map(despues.filter((p) => p.activo).map((p) => [p.sku, p.marca]));
  const cambios = new Map<string, { antes: string; despues: string }>();
  for (const p of antes) {
    const slug = slugificar(p.marca);
    const nueva = nuevaPorSku.get(p.sku);
    if (!p.activo || nueva === undefined || slugificar(nueva) === slug) continue;
    if (!CONOCIDAS.has(slug)) continue;
    if (siguen.has(slug) || redirigidas.has(slug)) continue;
    cambios.set(slug, { antes: slug, despues: slugificar(nueva) });
  }
  return [...cambios.values()];
}
