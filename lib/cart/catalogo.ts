// El catálogo que necesita el carrito (CatalogoSku) y cómo llega al navegador.
//
// Hasta diciembre de 2026 app/layout.tsx se lo pasaba a CartProvider, y la
// lista entera —unos 65 KB— quedaba escrita en CADA página, varias veces por
// página (el HTML, el .rsc y sus segmentos): 84 de los 153 MB que el build
// dejaba en .next/server/app. Ahora sale por dos lados, y ninguno es el layout:
//
// - /carrito la trae en su propia página. Es donde se arma el pedido, y no
//   puede depender de una descarga aparte que falle.
// - El resto del sitio la baja de RUTA_CATALOGO_CARRITO, y solo si hay algo en
//   el carrito: sirve para que el contador del nav no cuente lo que /carrito
//   va a quitar.
import type { Retirado } from "../catalog/retirados.ts";
import type { Producto } from "../catalog/types.ts";
import type { CatalogoSku } from "./types.ts";

export const RUTA_CATALOGO_CARRITO = "/carrito/catalogo.json";

/**
 * Solo lo que necesita el carrito, no el Producto completo. `retirados` es
 * RETIRADOS (lib/catalog/retirados.ts): llega como argumento porque este archivo
 * va en todas las páginas y esa lista no tiene por qué bajar al navegador.
 */
export function catalogoParaCarrito(
  productos: readonly Pick<
    Producto,
    "sku" | "slug" | "nombre" | "imagenes" | "activo" | "disponibilidad" | "precioCents"
  >[],
  retirados: readonly Retirado[],
): CatalogoSku[] {
  return productos.map((p) => {
    const anteriores = retirados
      .filter((r) => r.codigoCorregido && r.reemplazo === p.slug)
      .map((r) => r.sku);
    return {
      sku: p.sku,
      slug: p.slug,
      foto: p.imagenes[0]?.url,
      activo: p.activo,
      disponibilidad: p.disponibilidad,
      precioCents: p.precioCents,
      ...(anteriores.length > 0 ? { codigosAnteriores: anteriores, nombre: p.nombre } : {}),
    };
  });
}

/**
 * Lanza si la respuesta no es una lista con productos. Una lista vacía haría
 * que reconcile() diera TODO el carrito por retirado de la venta.
 */
export async function bajarCatalogoCarrito(opciones?: RequestInit): Promise<CatalogoSku[]> {
  const respuesta = await fetch(RUTA_CATALOGO_CARRITO, opciones);
  if (!respuesta.ok) throw new Error(`${RUTA_CATALOGO_CARRITO}: ${respuesta.status}`);
  const datos: unknown = await respuesta.json();
  if (!Array.isArray(datos) || datos.length === 0) {
    throw new Error(`${RUTA_CATALOGO_CARRITO}: la respuesta no trae productos`);
  }
  return datos as CatalogoSku[];
}
