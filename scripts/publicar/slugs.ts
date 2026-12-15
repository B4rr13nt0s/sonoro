// Freno de slugs del proceso «Publicar catálogo». Un slug publicado nunca
// cambia sin su 301 (CLAUDE.md § Mantenimiento del catálogo); el importador
// solo lo alerta, y el proceso no puede escribir la redirección, así que frena.

export type ProductoSlug = { sku: string; slug: string; nombre: string };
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
