// El selector de vehículos de /buscar
// (docs/superpowers/specs/2026-11-04-selector-vehiculos-design.md).
//
// Los datos de /buscar/vehiculos.json se reemplazan con page.route por un
// vehículo de prueba armado con el catálogo REAL (armarDatosVehiculos), así la
// prueba no depende de qué filas del libro estén revisadas, y los nombres de
// las tarjetas salen del catálogo, no se escriben a mano.
import { readFileSync } from "node:fs";

import { test, expect, type Page } from "@playwright/test";

import { INSTALACION } from "../lib/politicas.ts";
import type { Producto } from "../lib/catalog/types.ts";
import { armarDatosVehiculos } from "../lib/vehiculos/datos.ts";
import { notaReceptor, tituloVehiculo } from "../lib/vehiculos/textos.ts";
import type { Vehiculo } from "../lib/vehiculos/types.ts";

const CATALOGO = JSON.parse(readFileSync("data/catalog.json", "utf-8")) as Producto[];

const PRUEBA: Vehiculo = {
  marca: "Prueba",
  marcaSlug: "prueba",
  modelo: "Uno",
  modeloSlug: "uno",
  version: null,
  versionSlug: null,
  desde: 2008,
  hasta: 2012,
  radio1din: "con_marco",
  radio2din: "directo",
  ubicaciones: [
    { ubicacion: "Puertas delanteras", medidas: ['6.5"'], accesorio: "KSM-8" },
    { ubicacion: "Bandeja trasera", medidas: ['6x8"'], accesorio: null },
  ],
};

// Los receptores con anotación (NOTAS_RECEPTOR) entran como activos y
// disponibles: la anotación se prueba aunque el libro tenga ese producto
// agotado o inactivo en este momento. Lo mismo la pieza KSM-8, que la prueba
// comprueba que no se nombra.
const CATALOGO_PRUEBA = CATALOGO.map((p) =>
  notaReceptor(p.sku) || p.sku === "KSM-8"
    ? { ...p, activo: true, disponibilidad: "disponible" as const }
    : p,
);
const DATOS = armarDatosVehiculos([PRUEBA], CATALOGO_PRUEBA);

// Un modelo con dos tableros de fábrica en el mismo año: la cuarta lista,
// «Versión».
const CON_VERSIONES: Vehiculo[] = [
  { ...PRUEBA, modelo: "Dos", modeloSlug: "dos", version: "Tablero A", versionSlug: "tablero-a" },
  { ...PRUEBA, modelo: "Dos", modeloSlug: "dos", version: "Tablero B", versionSlug: "tablero-b" },
];
const DATOS_VERSIONES = armarDatosVehiculos(CON_VERSIONES, CATALOGO_PRUEBA);
const DOS_DIN = DATOS.receptores.find((r) => r.formato === "2-din");
const KSM8 = DATOS.piezas.find((p) => p.sku === "KSM-8");
const AP6650 = DATOS.receptores.find((r) => r.sku === "DMH-AP6650BT");
const CON_NOTA = DATOS.receptores.find((r) => notaReceptor(r.sku) !== null);

const TITULO = tituloVehiculo(PRUEBA, 2010);
const RUTA_ELEGIDA = "/buscar?vehiculo=prueba&modelo=uno&anio=2010";

async function servirDatos(page: Page, datos: typeof DATOS = DATOS) {
  await page.route("**/buscar/vehiculos.json", (ruta) =>
    ruta.fulfill({ json: datos, headers: { "content-type": "application/json" } }),
  );
}

// Cuánto se sale la página por la derecha: 0 si todo cabe.
async function sobranteHorizontal(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

// Dónde arranca el texto de un elemento (su caja más el relleno, o el primer
// nodo de texto: una pestaña no tiene relleno propio).
function inicioDelTexto(el: Element): number {
  const rango = document.createRange();
  rango.selectNodeContents(el);
  return rango.getBoundingClientRect().left;
}

// Sin fotos optimizadas, como en chat.spec.ts: un vehículo trae unas 45
// tarjetas, y en el runner de CI (pocos núcleos, caché de imágenes vacía) el
// optimizador de Next se quedaba con el procesador del servidor. La recarga,
// que espera a «load», pasaba los 30 s, y el clic en la pieza no llegaba a
// navegar en 5 s. Lo que se prueba acá son los datos y los enlaces, no las
// fotos.
test.beforeEach(async ({ page }) => {
  await page.route(/\/_next\/image/, (ruta) => ruta.abort());
});

// La tarjeta y, debajo, fuera de ella, las líneas de estado y de nota.
function itemDe(page: Page, nombre: string) {
  return page.locator("div.flex.flex-col.gap-2").filter({ hasText: nombre }).first();
}

test("elige marca, modelo y año en /buscar y muestra lo que cabe", async ({ page }) => {
  expect(DOS_DIN, "el catálogo no trae un receptor 2 DIN").toBeTruthy();
  expect(CON_NOTA, "ningún receptor con anotación llegó a los datos").toBeTruthy();
  await servirDatos(page);
  await page.goto("/buscar");
  await page.getByRole("tab", { name: "Por vehículo" }).click();
  await expect(page).toHaveURL(/\/buscar\?por=vehiculo$/);

  await page.getByLabel("Marca", { exact: true }).selectOption({ label: "Prueba" });
  await page.getByLabel("Modelo", { exact: true }).selectOption({ label: "Uno" });
  await page.getByLabel("Año", { exact: true }).selectOption({ label: "2010" });
  await expect(page).toHaveURL(new RegExp(`${RUTA_ELEGIDA.replaceAll("?", "\\?")}$`));

  await expect(page.getByRole("heading", { name: TITULO })).toBeVisible();
  await expect(itemDe(page, DOS_DIN!.nombre)).toBeVisible();

  await expect(page.getByRole("heading", { name: 'Puertas delanteras · 6.5"' })).toBeVisible();
  await expect(page.getByText('No hay bocinas de 6x8" en el catálogo.')).toBeVisible();
  await expect(page.getByText(INSTALACION)).toBeVisible();

  // Ninguna tarjeta dice si cabe ni con qué (decisión del negocio,
  // noviembre de 2026): eso se pregunta en el chat. La pieza no se nombra.
  await expect(page.getByText(/^Cabe/)).toHaveCount(0);
  await expect(page.getByText(/Requiere un marco/)).toHaveCount(0);
  await expect(page.getByRole("link", { name: KSM8!.nombre })).toHaveCount(0);
  await expect(itemDe(page, DOS_DIN!.nombre).locator(":scope > p")).toHaveCount(0);
  if (AP6650) {
    await expect(itemDe(page, AP6650.nombre).locator(":scope > p")).toHaveCount(0);
  }

  await expect(itemDe(page, CON_NOTA!.nombre).locator(":scope > p")).toHaveText([
    notaReceptor(CON_NOTA!.sku)!,
  ]);

  await page.reload();
  await expect(page.getByRole("heading", { name: TITULO })).toBeVisible();
  await expect(page.getByLabel("Marca", { exact: true })).toHaveValue("prueba");
  await expect(page.getByLabel("Modelo", { exact: true })).toHaveValue("uno");
  await expect(page.getByLabel("Año", { exact: true })).toHaveValue("2010");
});

test("«¿No está tu vehículo?» empieza donde empieza el texto de las listas", async ({ page }) => {
  await servirDatos(page);
  await page.goto("/buscar?por=vehiculo");
  const marca = page.getByLabel("Marca", { exact: true });
  await expect(marca).toBeEnabled();
  const [inicioLista, inicioLinea] = await Promise.all([
    marca.evaluate(
      (l) => l.getBoundingClientRect().left + parseFloat(getComputedStyle(l).paddingLeft),
    ),
    page
      .getByText("¿No está tu vehículo?")
      .evaluate(
        (p) => p.getBoundingClientRect().left + parseFloat(getComputedStyle(p).paddingLeft),
      ),
  ]);
  // El navegador dibuja el texto de un <select> unos 4 px más adentro que su
  // relleno: la línea va entre el relleno y esos 4 px de más.
  expect(inicioLinea - inicioLista).toBeGreaterThanOrEqual(0);
  expect(inicioLinea - inicioLista).toBeLessThanOrEqual(6);
});

test("cambiar de pestaña limpia la dirección", async ({ page }) => {
  await servirDatos(page);
  await page.goto(RUTA_ELEGIDA);
  await expect(page.getByRole("heading", { name: TITULO })).toBeVisible();

  await page.getByRole("tab", { name: "Por producto" }).click();
  await expect(page).toHaveURL(/\/buscar$/);
  await expect(page.getByRole("tab", { name: "Por producto" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByLabel("Marca", { exact: true })).toHaveCount(0);

  const campo = page.getByRole("combobox", { name: "Buscar en el catálogo" });
  await campo.fill("memphis");
  await campo.press("Enter");
  await expect(page).toHaveURL(/\/buscar\?q=memphis$/);
});

test("las flechas mueven entre pestañas", async ({ page }) => {
  await servirDatos(page);
  await page.goto("/buscar");
  const producto = page.getByRole("tab", { name: "Por producto" });
  const vehiculo = page.getByRole("tab", { name: "Por vehículo" });
  await producto.focus();
  await page.keyboard.press("ArrowRight");
  await expect(vehiculo).toHaveAttribute("aria-selected", "true");
  await expect(vehiculo).toBeFocused();
  await expect(page).toHaveURL(/\/buscar\?por=vehiculo$/);

  await page.keyboard.press("Home");
  await expect(producto).toHaveAttribute("aria-selected", "true");
  await expect(producto).toBeFocused();
  await expect(page).toHaveURL(/\/buscar$/);
});

test("vaciar la marca deja la pestaña de vehículo", async ({ page }) => {
  await servirDatos(page);
  await page.goto(RUTA_ELEGIDA);
  await expect(page.getByRole("heading", { name: TITULO })).toBeVisible();

  await page.getByLabel("Marca", { exact: true }).selectOption({ value: "" });
  await expect(page).toHaveURL(/\/buscar\?por=vehiculo$/);
  await expect(page.getByLabel("Marca", { exact: true })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Por vehículo" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("«Buscar» del header vuelve a «Por producto»", async ({ page }) => {
  await servirDatos(page);
  await page.goto(RUTA_ELEGIDA);
  await expect(page.getByRole("heading", { name: TITULO })).toBeVisible();

  await page.getByRole("banner").getByRole("link", { name: "Buscar", exact: true }).click();
  await expect(page).toHaveURL(/\/buscar$/);
  await expect(page.getByRole("combobox", { name: "Buscar en el catálogo" })).toBeVisible();
  await expect(page.getByRole("tab", { name: "Por producto" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("Esc en el campo vacío no cambia de pestaña", async ({ page }) => {
  await page.goto("/buscar");
  const campo = page.getByRole("combobox", { name: "Buscar en el catálogo" });
  await campo.focus();
  await campo.press("Escape");
  await expect(page).toHaveURL(/\/buscar$/);
  await expect(page.getByRole("tab", { name: "Por producto" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("si la descarga falla, ofrece reintentar", async ({ page }) => {
  await page.route("**/buscar/vehiculos.json", (ruta) => ruta.fulfill({ status: 500, body: "" }));
  await page.goto("/buscar?por=vehiculo");
  await expect(page.getByText("No se pudo cargar la lista de vehículos.")).toBeVisible();

  await page.unroute("**/buscar/vehiculos.json");
  await servirDatos(page);
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(
    page.getByLabel("Marca", { exact: true }).locator("option", { hasText: "Prueba" }),
  ).toHaveCount(1);
});

test("vehiculos.json no se indexa y el canonical de /buscar va sin parámetros", async ({
  page,
}) => {
  const respuesta = await page.request.get("/buscar/vehiculos.json");
  expect(respuesta.headers()["x-robots-tag"]).toBe("noindex");

  await servirDatos(page);
  await page.goto("/buscar?vehiculo=prueba");
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/buscar$/);
});

// La fila de listas se parte en las líneas que haga falta. Con «Versión» son
// cuatro listas de 160 px como mínimo: en un teléfono en horizontal o un
// tablero chico no caben en una línea y sobresalían de la página.
for (const ancho of [667, 700, 768]) {
  test(`a ${ancho} px las cuatro listas no desbordan la página`, async ({ page }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await servirDatos(page, DATOS_VERSIONES);
    await page.goto("/buscar?vehiculo=prueba&modelo=dos&anio=2010");
    const version = page.getByLabel("Versión", { exact: true });
    await expect(version).toBeVisible();
    expect(await sobranteHorizontal(page)).toBe(0);
    const caja = await version.boundingBox();
    expect(caja).not.toBeNull();
    expect(caja!.x + caja!.width).toBeLessThanOrEqual(ancho);
  });
}

test("una lista deshabilitada se ve apagada, con su flecha", async ({ page }) => {
  await servirDatos(page);
  await page.goto("/buscar?por=vehiculo");
  const marca = page.getByLabel("Marca", { exact: true });
  const modelo = page.getByLabel("Modelo", { exact: true });
  await expect(marca).toBeEnabled();
  await expect(modelo).toBeDisabled();
  await expect(marca).toHaveCSS("opacity", "1");
  await expect(modelo).toHaveCSS("opacity", "0.5");
  await expect(marca.locator("xpath=./following-sibling::*[name()='svg']")).toHaveCSS(
    "opacity",
    "1",
  );
  await expect(modelo.locator("xpath=./following-sibling::*[name()='svg']")).toHaveCSS(
    "opacity",
    "0.5",
  );

  await marca.selectOption({ label: "Prueba" });
  await expect(modelo).toBeEnabled();
  await expect(modelo).toHaveCSS("opacity", "1");
});

// Las pestañas, el texto de las listas y «¿No está tu vehículo?» arrancan en
// el mismo borde: las pestañas llevan un relleno a mano (PestanasBuscar) que
// copia el de ese párrafo, y nada más avisaría si uno de los dos cambia.
for (const ancho of [375, 1280]) {
  test(`a ${ancho} px las pestañas arrancan donde el texto de «¿No está tu vehículo?»`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: ancho, height: 900 });
    await servirDatos(page);
    await page.goto("/buscar?por=vehiculo");
    await expect(page.getByLabel("Marca", { exact: true })).toBeEnabled();
    const [pestana, linea, lista] = await Promise.all([
      page.getByRole("tab", { name: "Por producto" }).evaluate(inicioDelTexto),
      page.getByText("¿No está tu vehículo?").evaluate(inicioDelTexto),
      page
        .getByLabel("Marca", { exact: true })
        .evaluate(
          (l) => l.getBoundingClientRect().left + parseFloat(getComputedStyle(l).paddingLeft),
        ),
    ]);
    expect(Math.abs(pestana - linea)).toBeLessThanOrEqual(1);
    // El texto de un <select> se dibuja unos 4 px más adentro que su relleno.
    expect(pestana - lista).toBeGreaterThanOrEqual(0);
    expect(pestana - lista).toBeLessThanOrEqual(6);
  });
}
