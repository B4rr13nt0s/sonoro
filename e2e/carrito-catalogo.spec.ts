// El catálogo del carrito no va en cada página (lib/cart/catalogo.ts): lo trae
// /carrito, y el resto lo baja solo si hay algo en el carrito.
import { readFileSync } from "node:fs";

import { expect, test, type Page } from "@playwright/test";

import { formatQ } from "../lib/format/precio.ts";

const CATALOGO = JSON.parse(readFileSync("data/catalog.json", "utf-8")) as {
  sku: string;
  slug: string;
  nombre: string;
  precioCents: number;
  activo: boolean;
  disponibilidad: string;
  imagenes: { url: string }[];
}[];
const VENDIBLES = CATALOGO.filter((p) => p.activo && p.disponibilidad === "disponible");
const PRODUCTO = VENDIBLES[0];
const RUTA = "/carrito/catalogo.json";
const PRECIO_VIEJO = PRODUCTO.precioCents + 10000;

// Un carrito de antes: un precio que cambió y un producto que ya no existe.
async function conCarritoViejo(page: Page) {
  const fecha = "2026-01-01T00:00:00.000Z";
  const linea = (sku: string, nombreSnapshot: string, unitPriceCents: number) => ({
    sku,
    qty: 1,
    unitPriceCents,
    currency: "GTQ",
    nombreSnapshot,
    imagenSnapshot: null,
    addedAt: fecha,
  });
  await page.goto("/legal/terminos");
  await page.evaluate(
    (carrito) => localStorage.setItem("sonoro:cart", carrito),
    JSON.stringify({
      schemaVersion: 1,
      items: [
        linea(PRODUCTO.sku, PRODUCTO.nombre, PRECIO_VIEJO),
        linea("NO-EXISTE-1", "Producto retirado", 50000),
      ],
      createdAt: fecha,
      updatedAt: fecha,
    }),
  );
}

// `conocido`: el catálogo está al día, así que lo que no trae ya no se vende.
async function esperarCarritoCorregido(page: Page, conocido = true) {
  await expect(
    page.getByText(
      `El precio de ${PRODUCTO.nombre} cambió de ${formatQ(PRECIO_VIEJO)} a ${formatQ(PRODUCTO.precioCents)}.`,
    ),
  ).toBeVisible();
  await expect(
    page.getByText("Se quitó Producto retirado del carrito: ya no está a la venta."),
  ).toHaveCount(conocido ? 1 : 0);
  const href = await page.getByRole("link", { name: "Pedir por WhatsApp" }).getAttribute("href");
  const mensaje = new URL(href ?? "").searchParams.get("text") ?? "";
  expect(mensaje).toContain(formatQ(PRODUCTO.precioCents));
  expect(mensaje).not.toContain(formatQ(PRECIO_VIEJO));
  expect(mensaje.includes("Producto retirado")).toBe(!conocido);
}

test("ninguna página lleva el catálogo del carrito, salvo /carrito", async ({ request }) => {
  // La ficha de un producto no tiene por qué nombrar los slugs de todos los
  // demás: antes los traía los 300 y pico.
  const slugsEn = (html: string) => CATALOGO.filter((p) => html.includes(p.slug)).length;
  for (const ruta of [`/producto/${PRODUCTO.slug}`, "/nosotros", "/marcas", "/legal/terminos"]) {
    expect(slugsEn(await (await request.get(ruta)).text()), ruta).toBeLessThan(30);
  }
  expect(slugsEn(await (await request.get("/carrito")).text())).toBe(CATALOGO.length);
});

test("con el carrito vacío no se baja el catálogo; al agregar, una vez", async ({ page }) => {
  const pedidos: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === RUTA) pedidos.push(r.url());
  });
  await page.goto(`/producto/${PRODUCTO.slug}`);
  const boton = page.getByRole("button", { name: "Agregar al carrito" });
  await expect(boton).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(pedidos).toHaveLength(0);

  const respuesta = page.waitForResponse((r) => new URL(r.url()).pathname === RUTA);
  await boton.click();
  await expect(page.getByRole("button", { name: /^Has añadido 1/ })).toBeVisible();
  const recibida = await respuesta;
  expect(recibida.status()).toBe(200);
  expect(recibida.headers()["x-robots-tag"]).toBe("noindex");
  await expect(page.getByRole("link", { name: /^Carrito\s*1$/ }).first()).toBeVisible();
  expect(pedidos).toHaveLength(1);
});

test("el contador del nav descuenta lo que ya no se vende", async ({ page }) => {
  await conCarritoViejo(page);
  await page.goto("/nosotros");
  await expect(page.getByRole("link", { name: /^Carrito\s*1$/ }).first()).toBeVisible();
});

// Sin descarga no se sabe si lo que la página no conoce se retiró o es nuevo: se
// queda. Lo demás se corrige igual.
test("/carrito corrige y avisa aunque la descarga del catálogo falle", async ({ page }) => {
  await page.route(`**${RUTA}`, (r) => r.abort());
  await conCarritoViejo(page);
  await page.goto("/carrito");
  await esperarCarritoCorregido(page, false);
  expect(await page.evaluate(() => localStorage.getItem("sonoro:cart"))).toContain("NO-EXISTE-1");
});

test("un código corregido en el libro cambia la línea en vez de quitarla", async ({ page }) => {
  const retirados = JSON.parse(readFileSync("data/retirados.json", "utf-8")) as {
    sku: string;
    reemplazo?: string;
    codigoCorregido?: boolean;
  }[];
  const viejo = retirados.find(
    (r) => r.codigoCorregido && VENDIBLES.some((p) => p.slug === r.reemplazo),
  );
  if (!viejo) throw new Error("ningún código corregido sigue a la venta");
  const hoy = VENDIBLES.find((p) => p.slug === viejo.reemplazo)!;
  await conCarritoViejo(page);
  await page.evaluate(
    ([sku, precio]) => {
      const carrito = JSON.parse(localStorage.getItem("sonoro:cart") ?? "{}");
      carrito.items = [
        { ...carrito.items[0], sku, unitPriceCents: precio, nombreSnapshot: "Viejo" },
      ];
      localStorage.setItem("sonoro:cart", JSON.stringify(carrito));
    },
    [viejo.sku, hoy.precioCents] as const,
  );
  await page.goto("/carrito");
  await expect(
    page.getByText(`El código de Viejo cambió: ahora es ${hoy.sku}.`, { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("ya no está a la venta")).toHaveCount(0);
  const href = await page.getByRole("link", { name: "Pedir por WhatsApp" }).getAttribute("href");
  expect(new URL(href ?? "").searchParams.get("text")).toContain(`(${hoy.sku})`);
});

test("un producto que la página guardada no conoce no se borra ni se avisa como retirado", async ({
  page,
}) => {
  // `NO-EXISTE-1` se publicó después de armarse el HTML que tiene el navegador:
  // solo lo trae la descarga, que tarda.
  let soltar = () => {};
  const espera = new Promise<void>((r) => (soltar = r));
  await page.route(`**${RUTA}`, async (r) => {
    const catalogo = (await (await r.fetch()).json()) as object[];
    await espera;
    await r.fulfill({
      json: [
        ...catalogo,
        { sku: "NO-EXISTE-1", activo: true, disponibilidad: "disponible", precioCents: 50000 },
      ],
    });
  });
  await conCarritoViejo(page);
  await page.goto("/carrito");
  const pedir = page.getByRole("link", { name: "Pedir por WhatsApp" });
  // Con correcciones sin avisar todavía no se puede pedir: el pedido salía sin él.
  await expect(page.getByRole("button", { name: "Actualizando precios…" })).toBeDisabled();
  await expect(pedir).toHaveCount(0);
  const guardado = () => page.evaluate(() => localStorage.getItem("sonoro:cart"));
  expect(await guardado()).toContain("NO-EXISTE-1");
  await expect(page.getByText("ya no está a la venta")).toHaveCount(0);

  soltar();
  await expect(page.getByText(`a ${formatQ(PRODUCTO.precioCents)}.`)).toBeVisible();
  const mensaje = new URL((await pedir.getAttribute("href")) ?? "").searchParams.get("text") ?? "";
  expect(mensaje).toContain("Producto retirado");
  await expect(page.getByText("ya no está a la venta")).toHaveCount(0);
  expect(await guardado()).toContain("NO-EXISTE-1");
});

test("un precio publicado con /carrito abierto se corrige al volver a la pestaña", async ({
  page,
}) => {
  await conCarritoViejo(page);
  await page.goto("/carrito");
  await esperarCarritoCorregido(page);

  const precioNuevo = PRODUCTO.precioCents + 25000;
  await page.route(`**${RUTA}`, async (r) => {
    const catalogo = (await (await r.fetch()).json()) as { sku: string; precioCents: number }[];
    await r.fulfill({
      json: catalogo.map((p) => (p.sku === PRODUCTO.sku ? { ...p, precioCents: precioNuevo } : p)),
    });
  });
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

  const pedir = page.getByRole("link", { name: "Pedir por WhatsApp" });
  await expect
    .poll(async () => new URL((await pedir.getAttribute("href")) ?? "").searchParams.get("text"))
    .toContain(formatQ(precioNuevo));
  await expect(page.getByText(`a ${formatQ(precioNuevo)}.`)).toBeVisible();
});

test("llegar a /carrito desde el nav, sin recargar, también corrige", async ({ page }) => {
  await page.route(`**${RUTA}`, (r) => r.abort());
  await conCarritoViejo(page);
  await page.goto("/nosotros");
  // Sin catálogo, el contador muestra lo guardado.
  const enlace = page.getByRole("link", { name: /^Carrito\s*2$/ }).first();
  await enlace.click();
  await expect(page).toHaveURL(/\/carrito$/);
  await esperarCarritoCorregido(page, false);
});

test("la foto de una línea del carrito se ve entera, sin recortar", async ({ page }) => {
  const conFoto = VENDIBLES.find((p) => p.imagenes.length > 0);
  if (!conFoto) throw new Error("ningún producto disponible tiene foto");
  const fecha = "2026-01-01T00:00:00.000Z";
  await page.goto("/legal/terminos");
  await page.evaluate(
    (carrito) => localStorage.setItem("sonoro:cart", carrito),
    JSON.stringify({
      schemaVersion: 1,
      items: [
        {
          sku: conFoto.sku,
          qty: 1,
          unitPriceCents: conFoto.precioCents,
          currency: "GTQ",
          nombreSnapshot: conFoto.nombre,
          imagenSnapshot: null,
          addedAt: fecha,
        },
      ],
      createdAt: fecha,
      updatedAt: fecha,
    }),
  );
  await page.goto("/carrito");
  await expect(page.locator("main img").first()).toHaveCSS("object-fit", "contain");
});
