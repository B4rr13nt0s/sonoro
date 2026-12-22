// Las fotos salen de public/, ya reducidas. Ninguna debe pasar por el
// optimizador de Vercel (/_next/image) ni por Vercel Blob: los dos tienen un
// tope mensual en el plan gratis, y al pasarse el sitio se queda sin fotos.
import { readFileSync } from "node:fs";

import { expect, test } from "@playwright/test";

type Producto = { slug: string; activo: boolean; imagenes: { url: string }[] };

const catalogo = JSON.parse(readFileSync("data/catalog.json", "utf8")) as Producto[];
// Un sku con espacio y con varias fotos: la URL va codificada y hay miniaturas.
const producto = catalogo.find(
  (p) => p.activo && p.imagenes.length > 1 && p.imagenes[0].url.includes("%20"),
)!;

for (const ruta of [
  "/",
  "/catalogo",
  "/marcas",
  "/buscar?q=memphis",
  `/producto/${producto.slug}`,
]) {
  test(`las imágenes de ${ruta} cargan sin el optimizador ni Blob`, async ({ page }) => {
    const pedidas: string[] = [];
    const fallidas: string[] = [];
    page.on("request", (r) => {
      if (r.resourceType() === "image") pedidas.push(r.url());
    });
    page.on("response", (r) => {
      if (r.request().resourceType() === "image" && r.status() >= 400) fallidas.push(r.url());
    });
    await page.goto(ruta);
    // Las que están a la vista terminaron de cargar y tienen píxeles.
    await expect
      .poll(() =>
        page.evaluate(() => {
          const visibles = [...document.images].filter((img) => {
            const caja = img.getBoundingClientRect();
            return caja.width > 0 && caja.top < innerHeight && caja.bottom > 0;
          });
          return visibles.filter((img) => !img.complete || img.naturalWidth === 0).length;
        }),
      )
      .toBe(0);
    await page.locator("footer").scrollIntoViewIfNeeded();
    await page.waitForLoadState("networkidle");

    expect(pedidas.length).toBeGreaterThan(0);
    expect(pedidas.filter((url) => /_next\/image|blob\.vercel-storage/.test(url))).toEqual([]);
    expect(fallidas).toEqual([]);
  });
}

test("en un teléfono la ficha no baja la copia más grande de cada miniatura", async ({
  browser,
}) => {
  const contexto = await browser.newContext({
    viewport: { width: 375, height: 812 },
    deviceScaleFactor: 2,
  });
  const page = await contexto.newPage();
  await page.goto(`/producto/${producto.slug}`);
  const fotos = page.locator('main img[src*="/fotos/productos/"]');
  await expect(fotos.first()).toHaveJSProperty("complete", true);
  await expect
    .poll(() => fotos.nth(0).evaluate((img: HTMLImageElement) => img.currentSrc))
    .toMatch(/-828\.webp$/);
  await expect
    .poll(() => fotos.nth(1).evaluate((img: HTMLImageElement) => img.currentSrc))
    .toMatch(/-384\.webp$/);
  await contexto.close();
});

// En un teléfono la primera tarjeta de un listado es el pintado mayor de la
// página: en diferido, Lighthouse no llegaba al mínimo de rendimiento.
for (const ruta of ["/catalogo", "/catalogo/subwoofers", "/productos", "/marcas/memphis"]) {
  test(`en ${ruta} la primera foto carga con prioridad y la segunda en diferido`, async ({
    page,
  }) => {
    await page.goto(ruta);
    const fotos = page.locator('main img[src^="/fotos/productos/"]');
    await expect(fotos.first()).toHaveAttribute("loading", "eager");
    await expect(fotos.first()).toHaveAttribute("fetchpriority", "high");
    await expect(fotos.nth(1)).toHaveAttribute("loading", "lazy");
  });
}
