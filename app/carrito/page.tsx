import type { Metadata } from "next";

import { CarritoView } from "@/components/cart/CarritoView";
import { catalogoParaCarrito } from "@/lib/cart/catalogo.ts";
import { listAllProducts } from "@/lib/catalog/index.ts";
import { RETIRADOS } from "@/lib/catalog/retirados.ts";
import { metadataPagina } from "@/lib/seo/metadata.ts";

// El carrito vive en localStorage — no hay nada que pre-renderizar por
// slug ni por producto, así que a diferencia de /producto/[slug] esta ruta
// no necesita generateStaticParams. Solo la metadata es estática; el
// contenido real lo arma CarritoView (Client Component) en el navegador.
// Carrito es sesión/localStorage — sin valor de indexación, y su contenido
// cambia por visitante (CLAUDE.md § Modelo de conversión).
export const metadata: Metadata = metadataPagina({
  titulo: "Carrito",
  descripcion: "Revisa tu carrito y pide por WhatsApp.",
  ruta: "/carrito",
  noIndexar: true,
});

// Es la única página que lleva el catálogo del carrito adentro
// (lib/cart/catalogo.ts): el pedido se corrige contra él, y no puede depender
// de una descarga que falle. Con los inactivos, para distinguir «ya no está a
// la venta» de un sku que no existe.
export default async function CarritoPage() {
  return <CarritoView catalogo={catalogoParaCarrito(await listAllProducts(), RETIRADOS)} />;
}
