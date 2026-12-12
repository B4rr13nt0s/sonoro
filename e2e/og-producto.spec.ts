// La imagen de la vista previa de un enlace de producto: lo que WhatsApp
// muestra. Se mide lo que se sirve (formato, peso, medidas y qué hay en cada
// panel), no cómo se arma.
import { readFileSync } from "node:fs";

import { expect, test, type APIRequestContext } from "@playwright/test";
import sharp from "sharp";

type Producto = { slug: string; activo: boolean; imagenes: unknown[] };

const catalogo: unknown = JSON.parse(readFileSync("data/catalog.json", "utf8"));
const productos = (
  Array.isArray(catalogo) ? catalogo : (catalogo as { products: Producto[] }).products
) as Producto[];
const conFoto = productos.find((p) => p.activo && p.imagenes.length > 0);
const sinFoto = productos.find((p) => p.activo && p.imagenes.length === 0);

async function tarjeta(request: APIRequestContext, slug: string) {
  const ficha = await (await request.get(`/producto/${slug}`)).text();
  const url = ficha.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  expect(url, `og:image de ${slug}`).toBeTruthy();
  // Solo ruta y consulta: la URL absoluta lleva el dominio de SITE_URL.
  const { pathname, search } = new URL(url!);
  const respuesta = await request.get(pathname + search);
  const cuerpo = await respuesta.body();
  const { data, info } = await sharp(cuerpo).raw().toBuffer({ resolveWithObject: true });
  const pixel = (x: number, y: number) => {
    const i = (y * info.width + x) * info.channels;
    return [data[i], data[i + 1], data[i + 2]];
  };
  return { tipo: respuesta.headers()["content-type"], cuerpo, info, pixel };
}

function comprobarFormato(og: Awaited<ReturnType<typeof tarjeta>>) {
  expect(og.tipo).toBe("image/jpeg");
  expect(og.cuerpo.byteLength).toBeLessThan(300_000);
  expect([og.info.width, og.info.height]).toEqual([1200, 630]);
}

test("la tarjeta de un producto con foto la muestra sobre blanco, junto a los datos", async ({
  request,
}) => {
  const og = await tarjeta(request, conFoto!.slug);
  comprobarFormato(og);
  for (const canal of og.pixel(10, 10)) expect(canal).toBeGreaterThanOrEqual(250);
  for (const canal of og.pixel(1190, 10)) expect(canal).toBeLessThanOrEqual(20);
  // Algo dibujado en el panel de la foto: no es un cuadro blanco vacío.
  const panel = await sharp(og.cuerpo)
    .extract({ left: 40, top: 40, width: 550, height: 550 })
    .greyscale()
    .stats();
  expect(panel.channels[0].min).toBeLessThan(200);
});

test("la tarjeta de un producto sin foto sigue siendo la negra", async ({ request }) => {
  // Cuando todo el catálogo tiene foto (como desde diciembre de 2026) no hay con
  // qué probarla: se omite, y vuelve a correr sola cuando entre un producto sin foto.
  test.skip(!sinFoto, "todos los productos activos tienen foto");
  const og = await tarjeta(request, sinFoto!.slug);
  comprobarFormato(og);
  for (const canal of og.pixel(10, 10)) expect(canal).toBeLessThanOrEqual(20);
  for (const canal of og.pixel(1190, 10)) expect(canal).toBeLessThanOrEqual(20);
});
