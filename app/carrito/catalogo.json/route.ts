import { catalogoParaCarrito } from "@/lib/cart/catalogo.ts";
import { listAllProducts } from "@/lib/catalog/index.ts";
import { RETIRADOS } from "@/lib/catalog/retirados.ts";

// El catálogo mínimo del carrito, que baja CartProvider cuando hay algo en él
// (lib/cart/catalogo.ts). Se genera en el build, como /chat/catalogo.json: el
// catálogo es estático entre deploys. Desde Next 15 un GET no se cachea si no
// se pide.
//
// Sin filtrar `activo`: reconcile() distingue lo inactivo de lo que no existe.
export const dynamic = "force-static";

export async function GET() {
  return Response.json(catalogoParaCarrito(await listAllProducts(), RETIRADOS), {
    // Es público, pero no es una página para el buscador.
    headers: { "X-Robots-Tag": "noindex" },
  });
}
