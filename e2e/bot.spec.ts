// La página privada /bot (docs/superpowers/specs/2026-12-17-bot-whatsapp-design.md
// § Página privada `/bot`): sin BOT_PASSWORD no existe, sin sesión solo hay el
// formulario y nunca se ve un número de teléfono. La contraseña es la del
// servidor de pruebas (playwright.config.ts → BOT_PASSWORD); el servidor del
// puerto 3101 es el mismo build SIN esa variable.
//
// Ningún servidor de pruebas tiene Upstash: con sesión, la página dice que el
// almacén no está configurado y deja los controles apagados. Así el e2e no
// toca nunca el Redis real.
import { test, expect, type Page } from "@playwright/test";

const CONTRASENA = "contrasena-del-bot-e2e";
const SIN_CONTRASENA = "http://localhost:3101";

// Ocho dígitos o más seguidos (con espacios o guiones entre ellos): la forma
// de un teléfono. Los ids de Next y los hashes llevan letras en medio. Se mira
// el contenido de la página (`main`), no el pie: el pie de todo el sitio lleva
// el teléfono PÚBLICO de Sonoro (BUSINESS_PHONE), que no es de ningún cliente.
const TELEFONO = /(?<![\w-])\+?\d(?:[\s-]?\d){7,}(?![\w-])/;

async function entrar(page: Page) {
  await page.goto("/bot");
  await page.getByLabel("Contraseña").fill(CONTRASENA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: "Chats con Byron" })).toBeVisible();
}

test("sin BOT_PASSWORD la ruta no existe", async ({ request }) => {
  const respuesta = await request.get(`${SIN_CONTRASENA}/bot`);
  expect(respuesta.status()).toBe(404);
  // El cotizador de ese mismo servidor sigue con su propia variable.
  expect((await request.get(`${SIN_CONTRASENA}/cotizador`)).status()).toBe(200);
});

test("sin sesión solo hay el formulario, sin ningún número y sin indexar", async ({ page }) => {
  const respuesta = await page.request.get("/bot");
  expect(respuesta.status()).toBe(200);
  const html = await respuesta.text();
  expect(html).toContain('type="password"');
  expect(html).toMatch(/<meta name="robots" content="noindex/);
  expect(html).not.toContain("Chats con Byron");
  // Lo visible: ni un teléfono, ni enmascarado.
  await page.goto("/bot");
  const texto = await page.locator("main").innerText();
  expect(texto).not.toMatch(TELEFONO);
  expect(texto).not.toContain("••••");
});

test("una contraseña incorrecta no entra", async ({ page }) => {
  await page.goto("/bot");
  await page.getByLabel("Contraseña").fill("otra-contrasena-larga");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("Contraseña incorrecta.")).toBeVisible();
  await expect(page.getByLabel("Contraseña")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Chats con Byron" })).toHaveCount(0);
});

test("la sesión del cotizador no abre /bot", async ({ page }) => {
  await page.goto("/cotizador");
  await page.getByLabel("Contraseña").fill("contrasena-de-prueba-e2e");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("textbox", { name: "Buscar productos" })).toBeVisible();

  await page.goto("/bot");
  await expect(page.getByLabel("Contraseña")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Chats con Byron" })).toHaveCount(0);
});

test("con la contraseña, sin almacén configurado lo dice y apaga los controles", async ({
  page,
}) => {
  await entrar(page);
  await expect(page.getByText("El almacén del bot no está configurado")).toBeVisible();
  await expect(page.getByRole("radio", { name: "Sonnet 5.5" })).toBeDisabled();
  await expect(page.getByRole("radio", { name: "Bajo" })).toBeDisabled();
  await expect(page.getByRole("button", { name: /Pausar el bot/ })).toBeDisabled();
  // El chat de la web no tiene qué hacer aquí: no se dibuja, como en /carrito.
  await expect(page.getByRole("button", { name: "Preguntar" })).toHaveCount(0);
  expect(await page.locator("main").innerText()).not.toMatch(TELEFONO);
});

test("salir cierra la sesión", async ({ page }) => {
  await entrar(page);
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page.getByLabel("Contraseña")).toBeVisible();

  await page.goto("/bot");
  await expect(page.getByLabel("Contraseña")).toBeVisible();
});

test("robots.txt no deja rastrear /bot", async ({ request }) => {
  const respuesta = await request.get("/robots.txt");
  expect(await respuesta.text()).toContain("Disallow: /bot");
});
