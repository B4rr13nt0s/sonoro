// Flujo crítico de docs/PLAN.md § Fase 6/8: buscar → filtrar → agregar dos
// productos → abrir el carrito → verificar el texto EXACTO del mensaje de
// WhatsApp generado (incluye el formato de precio).
//
// El precio (formatQ) se calcula con la función real de
// lib/format/precio.ts — así el test no depende de teclear a mano el
// espacio duro U+00A0 (invisible, fácil de escribir mal). La PLANTILLA del
// mensaje (orden de líneas, texto literal) sí está escrita a mano acá, no
// llamando a buildOrderMessage: si llamara a la misma función que arma el
// mensaje real, el test nunca detectaría una regresión de texto en esa
// función. El objetivo es probar la integración (¿la UI de verdad conecta
// carrito → mensaje → URL de WhatsApp?), no repetir lo que ya cubren
// lib/whatsapp/*.test.ts.
import { test, expect, type Page } from "@playwright/test";

import { formatQ } from "../lib/format/precio.ts";
import { buildOrderRef } from "../lib/whatsapp/ref.ts";
import { disponible, escapar, marcaCon, type ProductoE2E } from "./productos.ts";

// El nombre, el código y el precio de cada producto salen del catálogo, no de
// algo escrito acá: el libro se edita (el 15 de octubre de 2026 subieron dos
// precios y el Ref fijo dejó el CI en rojo sin que nada estuviera roto). Lo que
// este test prueba es que la UI conecta carrito → Ref → mensaje.
// El Ref depende de cart.createdAt (lib/cart/context.ts: new Date() al
// crear/tocar el carrito) Y del contenido del carrito (sku, qty y precio de
// cada línea) vía buildOrderRef (hash FNV-1a determinista,
// lib/whatsapp/ref.ts). Con el reloj congelado en FECHA_CONGELADA y las dos
// líneas de abajo (1x PRODUCTO_1, 1x PRODUCTO_2) es siempre el mismo para un
// mismo catálogo, y se calcula con los precios vigentes.
const FECHA_CONGELADA = new Date("2026-01-01T00:00:00.000Z");

// Dos productos reales, misma marca en categorías distintas, para que «buscar
// + filtrar» tenga sentido. La marca es Pioneer porque tiene pocos productos: la
// búsqueda los muestra de a doce. Si Pioneer se queda sin subwoofers o sin
// receptores disponibles (tiene un solo subwoofer), entra otra marca que tenga
// ambos; y «Ver más» se pulsa hasta encontrar cada producto.
const MARCA = marcaCon("Pioneer", ["Subwoofers", "Receptores"]);
const deLaMarca = (categoria: string) => (p: ProductoE2E) =>
  p.marca === MARCA && p.categoria === categoria;
const PRODUCTO_1 = disponible("TS-W312D4", deLaMarca("Subwoofers"));
const PRODUCTO_2 = disponible("MVH-X700BT", deLaMarca("Receptores"));

/** El enlace a un producto en /buscar, pulsando «Ver más» hasta que aparezca. */
async function enlaceEnBuscar(page: Page, producto: ProductoE2E) {
  const enlace = page.getByRole("link", { name: new RegExp(escapar(producto.nombre)) });
  const mas = page.getByRole("button", { name: /^Ver \d+ resultados más$/ });
  await expect(page.getByRole("heading", { name: /^\d+ resultados?$/ })).toBeVisible();
  while ((await enlace.count()) === 0 && (await mas.count()) > 0) await mas.click();
  return enlace.first();
}

const REF_ESPERADO = buildOrderRef(FECHA_CONGELADA.toISOString(), [
  { sku: PRODUCTO_1.sku, qty: 1, unitPriceCents: PRODUCTO_1.precioCents },
  { sku: PRODUCTO_2.sku, qty: 1, unitPriceCents: PRODUCTO_2.precioCents },
]);

test("buscar, filtrar, agregar dos productos y verificar el mensaje de WhatsApp", async ({
  page,
}) => {
  // Reloj congelado ANTES de la primera navegación, para que el primer
  // new Date() de la app (al crear/tocar el carrito) use esta fecha.
  // setFixedTime, no install(): install() arranca en esta fecha pero SIGUE
  // avanzando en tiempo real — con eso el createdAt real difiere en los
  // milisegundos que tarda el flujo completo, y el Ref deja de ser
  // predecible. setFixedTime detiene el reloj de verdad.
  await page.clock.setFixedTime(FECHA_CONGELADA);

  // 1) Buscar
  await page.goto("/buscar");
  await page.getByLabel("Buscar en el catálogo").fill(MARCA.toLowerCase());
  await page.getByLabel("Buscar en el catálogo").press("Enter");
  // Sin fijar el número: el conteo crece cada vez que se importa catálogo, y
  // lo que este paso comprueba es que la búsqueda corrió y trajo resultados
  // — que los dos productos estén visibles lo verifican las líneas de abajo.
  await expect(page.getByRole("heading", { name: /^\d+ resultados?$/ })).toBeVisible();

  const linkProducto1 = await enlaceEnBuscar(page, PRODUCTO_1);
  const linkProducto2 = await enlaceEnBuscar(page, PRODUCTO_2);
  await expect(linkProducto1).toBeVisible();
  await expect(linkProducto2).toBeVisible();

  // 2) Filtrar por categoría — Subwoofers deja ver solo el producto 1
  // Cada filtro vuelve a los primeros doce: hay que pulsar «Ver más» de nuevo.
  await page.getByRole("button", { name: new RegExp(`^${PRODUCTO_1.categoria}`) }).click();
  await enlaceEnBuscar(page, PRODUCTO_1);
  await expect(linkProducto1).toBeVisible();
  await expect(linkProducto2).not.toBeVisible();

  // Volver a "Todo" confirma que el filtro de verdad filtraba, no que
  // siempre mostró lo mismo.
  await page.getByRole("button", { name: "Todo" }).click();
  await enlaceEnBuscar(page, PRODUCTO_1);
  await enlaceEnBuscar(page, PRODUCTO_2);
  await expect(linkProducto1).toBeVisible();
  await expect(linkProducto2).toBeVisible();

  // 3) Agregar el primer producto
  await linkProducto1.click();
  await expect(page.getByRole("heading", { level: 1, name: PRODUCTO_1.nombre })).toBeVisible();
  await page.getByRole("button", { name: "Agregar al carrito" }).click();

  // 4) Buscar de nuevo y agregar el segundo producto — el carrito vive en
  // localStorage, así que sobrevive a la recarga real de page.goto().
  await page.goto("/buscar");
  await page.getByLabel("Buscar en el catálogo").fill(MARCA.toLowerCase());
  await page.getByLabel("Buscar en el catálogo").press("Enter");
  await (await enlaceEnBuscar(page, PRODUCTO_2)).click();
  await expect(page.getByRole("heading", { level: 1, name: PRODUCTO_2.nombre })).toBeVisible();
  await page.getByRole("button", { name: "Agregar al carrito" }).click();

  // 5) Abrir el carrito y verificar las dos líneas
  await page.goto("/carrito");
  await expect(page.getByText(PRODUCTO_1.nombre, { exact: true })).toBeVisible();
  await expect(page.getByText(PRODUCTO_1.sku, { exact: true })).toBeVisible();
  await expect(page.getByText(PRODUCTO_2.nombre, { exact: true })).toBeVisible();
  await expect(page.getByText(PRODUCTO_2.sku, { exact: true })).toBeVisible();
  await expect(page.getByText(`Ref: ${REF_ESPERADO}`)).toBeVisible();

  // 6) El mensaje de WhatsApp — se lee el href, nunca se hace click (no
  // depende de que wa.me responda en CI/red real).
  const href = await page.getByRole("link", { name: "Pedir por WhatsApp" }).getAttribute("href");
  if (!href) throw new Error('No se encontró el link "Pedir por WhatsApp"');

  const url = new URL(href);
  expect(url.origin + url.pathname).toBe("https://wa.me/50200000000");
  const mensaje = url.searchParams.get("text");

  const subtotalCents = PRODUCTO_1.precioCents + PRODUCTO_2.precioCents;
  const mensajeEsperado = [
    "Hola Sonoro, quiero pedir:",
    "",
    `1x ${PRODUCTO_1.nombre} (${PRODUCTO_1.sku}) — ${formatQ(PRODUCTO_1.precioCents)}`,
    `1x ${PRODUCTO_2.nombre} (${PRODUCTO_2.sku}) — ${formatQ(PRODUCTO_2.precioCents)}`,
    "",
    `Subtotal: ${formatQ(subtotalCents)}`,
    "Envío: gratis",
    `Total: ${formatQ(subtotalCents)}`,
    `Ref: ${REF_ESPERADO}`,
  ].join("\n");

  expect(mensaje).toBe(mensajeEsperado);
});
