// Copia FIJA del catálogo y de la guía de vehículos para las pruebas de
// comportamiento: búsqueda, chat y herramientas del bot.
//
// Esas pruebas miran cómo responde el código, y usan productos y vehículos
// concretos como ejemplo. Los procesos de «Publicar» corren `npm run test`
// con los datos recién importados: si leyeran data/, marcar un producto
// agotado o agregar un vehículo frenaría la publicación sin que quien publica
// pueda arreglarlo. Las pruebas que cuidan los datos publicados (conteos,
// fotos, logos, skus) sí leen data/.
//
// Se actualiza a mano, cuando una prueba necesite datos nuevos:
//   cp data/catalog.json data/brands.json data/vehiculos.json pruebas/datos/
import { readFileSync } from "node:fs";

import { conEscalaFoto } from "../lib/catalog/escala-foto.ts";
import { BrandsSchema, CatalogoSchema, type Brand, type Producto } from "../lib/catalog/types.ts";
import { parsearVehiculosArchivo } from "../lib/vehiculos/archivo.ts";
import type { Vehiculo } from "../lib/vehiculos/types.ts";

const leer = (nombre: string): unknown =>
  JSON.parse(readFileSync(new URL(`./datos/${nombre}`, import.meta.url), "utf-8"));

/** El catálogo entero, como lo entrega el adaptador: en orden y con `escalaFoto`. */
export const TODOS_LOS_PRODUCTOS: Producto[] = CatalogoSchema.parse(leer("catalog.json")).map(
  conEscalaFoto,
);
export const PRODUCTOS_ACTIVOS: Producto[] = TODOS_LOS_PRODUCTOS.filter((p) => p.activo);
export const MARCAS: Brand[] = BrandsSchema.parse(leer("brands.json"));
export const VEHICULOS: Vehiculo[] = parsearVehiculosArchivo(leer("vehiculos.json"));
