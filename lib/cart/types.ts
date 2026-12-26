// CLAUDE.md § Modelo de conversión: carrito → WhatsApp — estructura del ítem
// "diseñada como si ya hubiera pagos". CartItem guarda un snapshot tomado al
// agregar (precio, nombre, imagen) — la Fase 7 (pagos en línea) lo necesita
// tal cual. reconcile() (./reconcile.ts) corrige ese snapshot contra el
// catálogo actual al hidratar, pero el campo persistido sigue siendo un
// snapshot, no una referencia viva.
import { z } from "zod";

import { MonedaSchema, type Disponibilidad } from "../catalog/types.ts";

export const SCHEMA_VERSION = 1;

/**
 * Tope de unidades por línea. No es una regla del negocio —un instalador
 * puede pedir veinte bocinas— sino un freno a la cantidad absurda: el
 * registro de cotizaciones descarta las líneas con más de 999 unidades
 * (lib/quoteLog/types.ts), así que un pedido que pase de ahí se cerraría por
 * WhatsApp sin quedar registrado.
 *
 * Lo aplica el reducer, no solo la interfaz: hasta septiembre de 2026 el
 * tope vivía en el selector de la ficha, pero el «+» del carrito no lo
 * tenía, y agregar 99 dos veces desde la ficha sumaba 198.
 */
export const MAX_CANTIDAD_POR_LINEA = 99;

export const CartItemSchema = z.object({
  sku: z.string(),
  qty: z.number().int().positive(),
  unitPriceCents: z.number().int().nonnegative(),
  currency: MonedaSchema,
  nombreSnapshot: z.string(),
  imagenSnapshot: z.string().nullable(),
  addedAt: z.iso.datetime(),
});
export type CartItem = z.infer<typeof CartItemSchema>;

export const CartSchema = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  items: z.array(CartItemSchema),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Cart = z.infer<typeof CartSchema>;

export function crearCarritoVacio(now: string): Cart {
  return { schemaVersion: SCHEMA_VERSION, items: [], createdAt: now, updatedAt: now };
}

// Vista mínima del catálogo que necesita reconcile() (./reconcile.ts) — no
// el Producto completo de lib/catalog. La arma catalogoParaCarrito()
// (./catalogo.ts) en el servidor, porque el adaptador de catálogo lee el
// filesystem y no corre en el navegador.
export type CatalogoSku = {
  sku: string;
  // Para que /carrito enlace cada línea a su ficha. Opcional: reconcile() no
  // lo usa, y sin él la línea se muestra sin enlace.
  slug?: string;
  // URL de la foto principal, para la miniatura de /carrito: el CartItem
  // guarda una copia (imagenSnapshot) que envejece cuando cambia dónde viven
  // las fotos, así que la línea muestra la del catálogo (./foto.ts).
  foto?: string;
  activo: boolean;
  disponibilidad: Disponibilidad;
  precioCents: number;
  // Solo en un producto cuyo código se corrigió en el libro: los códigos con que
  // se vendió antes, para que una línea guardada con uno de ellos siga siendo
  // este producto, y su nombre de hoy, que trae el código nuevo.
  codigosAnteriores?: string[];
  nombre?: string;
};
