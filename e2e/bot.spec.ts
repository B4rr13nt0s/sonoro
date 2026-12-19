// La pestaña «Bot» de /admin (docs/superpowers/specs/2026-12-17-bot-whatsapp-design.md
// § Página privada `/bot`): sin ADMIN_PASSWORD no existe, sin sesión solo hay el
// formulario y nunca se ve un número de teléfono. La contraseña es la del
// servidor de pruebas (playwright.config.ts → ADMIN_PASSWORD); el servidor del
// puerto 3101 es el mismo build SIN esa variable.
//
// Ningún servidor de pruebas tiene Upstash: con sesión, la página dice que el
// almacén no está configurado y deja los controles apagados. Así el e2e no
// toca nunca el Redis real.
import { test, expect, type Page } from "@playwright/test";

const CONTRASENA = "contrasena-de-prueba-e2e";
const SIN_CONTRASENA = "http://localhost:3101";

// Ocho dígitos o más seguidos (con espacios o guiones entre ellos): la forma
// de un teléfono. Los ids de Next y los hashes llevan letras en medio. Se mira
// el contenido de la página (`main`), no el pie: el pie de todo el sitio lleva
// el teléfono PÚBLICO de Sonoro (BUSINESS_PHONE), que no es de ningún cliente.
const TELEFONO = /(?<![\w-])\+?\d(?:[\s-]?\d){7,}(?![\w-])/;

// Con el número de Sonoro del servidor de pruebas (NEXT_PUBLIC_WHATSAPP_NUMBER).
const NUMERO_SONORO = "0000-0000";
const TITULO_CHATS = `Chats del ${NUMERO_SONORO}`;

async function entrar(page: Page) {
  await page.goto("/admin/bot");
  await page.getByLabel("Contraseña").fill(CONTRASENA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { name: TITULO_CHATS })).toBeVisible();
}

test("sin ADMIN_PASSWORD nada de /admin existe", async ({ request }) => {
  for (const ruta of ["/admin", "/admin/cotizador", "/admin/bot"]) {
    expect((await request.get(`${SIN_CONTRASENA}${ruta}`)).status(), ruta).toBe(404);
  }
});

test("sin sesión solo hay el formulario, sin ningún número y sin indexar", async ({ page }) => {
  const respuesta = await page.request.get("/admin/bot");
  expect(respuesta.status()).toBe(200);
  const html = await respuesta.text();
  expect(html).toContain('type="password"');
  expect(html).toMatch(/<meta name="robots" content="noindex/);
  expect(html).not.toContain("Chats del");
  // Lo visible: ni un teléfono, ni enmascarado.
  await page.goto("/admin/bot");
  const texto = await page.locator("main").innerText();
  expect(texto).not.toMatch(TELEFONO);
  expect(texto).not.toContain("••••");
});

test("una contraseña incorrecta no entra", async ({ page }) => {
  await page.goto("/admin/bot");
  await page.getByLabel("Contraseña").fill("otra-contrasena-larga");
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByText("Contraseña incorrecta.")).toBeVisible();
  await expect(page.getByLabel("Contraseña")).toBeVisible();
  await expect(page.getByRole("heading", { name: TITULO_CHATS })).toHaveCount(0);
});

test("una sola sesión abre las dos pestañas, y el borrador sobrevive al cambio", async ({
  page,
}) => {
  // /admin lleva a la primera pestaña, con el formulario.
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/cotizador$/);
  await page.getByLabel("Contraseña").fill(CONTRASENA);
  await page.getByRole("button", { name: "Entrar" }).click();
  await page.getByLabel("Cliente (opcional)").fill("Ana");

  const pestanas = page.getByRole("navigation", { name: "Herramientas" });
  await pestanas.getByRole("link", { name: "Bot" }).click();
  await expect(page).toHaveURL(/\/admin\/bot$/);
  await expect(page.getByRole("heading", { name: TITULO_CHATS })).toBeVisible();
  await expect(pestanas.getByRole("link", { name: "Bot" })).toHaveAttribute("aria-current", "page");

  await pestanas.getByRole("link", { name: "Cotizador" }).click();
  await expect(page.getByLabel("Cliente (opcional)")).toHaveValue("Ana");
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
  // El único número que se ve es el de Sonoro, en el título.
  const texto = await page.locator("main").innerText();
  expect(texto.replace(NUMERO_SONORO, "")).not.toMatch(TELEFONO);
});

test("salir cierra la sesión de las dos pestañas", async ({ page }) => {
  await entrar(page);
  await page.getByRole("button", { name: "Salir" }).click();
  await expect(page.getByLabel("Contraseña")).toBeVisible();

  for (const ruta of ["/admin/bot", "/admin/cotizador"]) {
    await page.goto(ruta);
    await expect(page.getByLabel("Contraseña")).toBeVisible();
  }
});
