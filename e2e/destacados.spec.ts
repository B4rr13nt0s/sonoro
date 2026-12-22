// El carrusel de «Destacados» de la portada: pasa TODOS los destacados del
// catálogo en orden aleatorio, se mueve solo, y se puede detener.
import { readFileSync } from "node:fs";
import path from "node:path";

import { test, expect, type Page } from "@playwright/test";

const catalogo = JSON.parse(
  readFileSync(path.join(process.cwd(), "data", "catalog.json"), "utf-8"),
) as { sku: string; activo: boolean; destacado: boolean }[];
const DESTACADOS = catalogo.filter((p) => p.activo && p.destacado).length;

// Sin WebGL ni imágenes: el carrusel 3D de la portada pelea por el procesador.
async function abrirPortada(page: Page) {
  await page.route(/\.(webp|png|jpe?g)(\?.*)?$/, (ruta) => ruta.abort());
  await page.goto("/");
  const carrusel = page.getByRole("group", { name: "Productos destacados" });
  await carrusel.scrollIntoViewIfNeeded();
  return carrusel;
}

const pista = (page: Page) =>
  page.getByRole("group", { name: "Productos destacados" }).locator("ul");
const posicion = (page: Page) => pista(page).evaluate((el) => el.scrollLeft);

// Espera a que termine la animación de desplazamiento (dos lecturas iguales).
async function reposo(page: Page) {
  let anterior = -1;
  await expect
    .poll(
      async () => {
        const ahora = await posicion(page);
        const quieto = ahora === anterior;
        anterior = ahora;
        return quieto;
      },
      { intervals: [300] },
    )
    .toBe(true);
  return posicion(page);
}

async function orden(page: Page) {
  return pista(page)
    .locator("li:not([data-copia]) a")
    .evaluateAll((enlaces) => enlaces.map((a) => a.getAttribute("href")));
}

// La tarjeta `indice` de la pista, ya hidratado el carrusel (con sus copias):
// su enlace y el punto de la pantalla donde se pulsa.
async function tarjeta(page: Page, indice: number) {
  await expect(pista(page).locator("li").nth(DESTACADOS)).toBeAttached();
  const enlace = pista(page).locator("li").nth(indice).locator("a").first();
  const caja = (await enlace.boundingBox())!;
  return {
    destino: (await enlace.getAttribute("href"))!,
    x: caja.x + caja.width / 2,
    y: caja.y + 40,
  };
}

async function clic(page: Page, x: number, y: number, ms: number) {
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(ms);
  await page.mouse.up();
}

// El clic más normal, en la primera página, que es como se llega: si la pista
// se mueve al apretar, debajo del puntero queda otra tarjeta y no hay clic.
test("un clic corto en la primera página abre el producto", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await abrirPortada(page);
  const { destino, x, y } = await tarjeta(page, 1);
  await clic(page, x, y, 80);
  await expect(page).toHaveURL(new RegExp(`${destino}$`));
});

test("al final de la vuelta, las tarjetas repetidas también abren su producto", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await abrirPortada(page);
  await expect(pista(page).locator("li").nth(DESTACADOS)).toBeAttached();
  // La primera copia queda a media vista.
  await pista(page).evaluate((ul, n) => {
    const li = ul.querySelectorAll("li");
    ul.scrollLeft = (li[n] as HTMLElement).offsetLeft - (li[0] as HTMLElement).offsetLeft - 500;
  }, DESTACADOS);
  const { destino, x, y } = await tarjeta(page, DESTACADOS);
  await clic(page, x, y, 120);
  await expect(page).toHaveURL(new RegExp(`${destino}$`));
});

test("las tarjetas repetidas no entran al recorrido del teclado", async ({ page }) => {
  await abrirPortada(page);
  await expect(pista(page).locator("li").nth(DESTACADOS)).toBeAttached();
  const enlaces = pista(page).locator("li[aria-hidden] a");
  expect(await enlaces.count()).toBeGreaterThan(0);
  expect(
    await enlaces.evaluateAll((as) => as.every((a) => (a as HTMLElement).tabIndex === -1)),
  ).toBe(true);
});

test.describe("con el dedo", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 375, height: 800 } });

  test("un toque en la primera página abre el producto", async ({ page }) => {
    await abrirPortada(page);
    const { destino, x, y } = await tarjeta(page, 0);
    await page.touchscreen.tap(x, y);
    await expect(page).toHaveURL(new RegExp(`${destino}$`));
  });

  test("deslizar hacia atrás desde el inicio da la vuelta", async ({ page }) => {
    await abrirPortada(page);
    const { x, y } = await tarjeta(page, 0);
    const cdp = await page.context().newCDPSession(page);
    const dedo = (type: "touchStart" | "touchMove" | "touchEnd", dx?: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: dx === undefined ? [] : [{ x: x - 100 + dx, y }],
      });
    await dedo("touchStart", 0);
    for (let dx = 20; dx <= 200; dx += 20) {
      await dedo("touchMove", dx);
      await page.waitForTimeout(16);
    }
    await dedo("touchEnd");
    await expect.poll(() => posicion(page), { timeout: 4000 }).toBeGreaterThan(5000);
    expect(new URL(page.url()).pathname).toBe("/");
  });
});

test("trae todos los destacados del catálogo, cada uno una vez", async ({ page }) => {
  await abrirPortada(page);
  const enlaces = (await orden(page)) as string[];
  expect(enlaces).toHaveLength(DESTACADOS);
  expect(new Set(enlaces).size).toBe(DESTACADOS);
});

test("el orden cambia de una visita a otra", async ({ page }) => {
  await abrirPortada(page);
  const primera = (await orden(page)).join();
  await page.reload();
  await abrirPortada(page);
  // Con 78 destacados, dos órdenes al azar iguales son prácticamente imposibles.
  expect((await orden(page)).join()).not.toBe(primera);
});

test("abre en el primer lugar, sin desplazar, aunque se reordene al hidratar", async ({ page }) => {
  await abrirPortada(page);
  await page.waitForTimeout(1500);
  expect(await posicion(page)).toBeLessThan(5);
});

test("las flechas lo desplazan, y la de atrás desde el inicio da la vuelta", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await abrirPortada(page);
  await page.getByRole("button", { name: "Destacados siguientes" }).click();
  expect(await reposo(page)).toBeGreaterThan(1000);
  await page.getByRole("button", { name: "Destacados anteriores" }).click();
  expect(await reposo(page)).toBeLessThan(5);
  await page.getByRole("button", { name: "Destacados anteriores" }).click();
  expect(await reposo(page)).toBeGreaterThan(5000);
});

test("quieto 5 s, luego avanza sin escalones a una tarjeta cada 3 s, y da la vuelta sin salto", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await abrirPortada(page);
  // El puntero fuera del carrusel: encima de él también se detiene.
  await page.mouse.move(2, 2);
  await page.waitForTimeout(500);

  // Quieto durante la espera inicial.
  await page.waitForTimeout(3500);
  expect(await posicion(page)).toBeLessThan(5);

  // Después corre: muchas lecturas seguidas, todas hacia adelante y en pasos
  // chicos (con escalones habría saltos de cientos de píxeles).
  await expect.poll(() => posicion(page), { timeout: 6000 }).toBeGreaterThan(3);
  const lecturas: number[] = [];
  const t0 = Date.now();
  while (Date.now() - t0 < 3000) {
    lecturas.push(await posicion(page));
    await page.waitForTimeout(100);
  }
  const pasos = lecturas.slice(1).map((v, k) => v - lecturas[k]!);
  expect(Math.min(...pasos)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...pasos)).toBeLessThan(40);
  // Una tarjeta (181 px más 16 de separación) cada 3 s: ~66 px/s.
  const recorrido = lecturas.at(-1)! - lecturas[0]!;
  expect(recorrido).toBeGreaterThan(120);
  expect(recorrido).toBeLessThan(280);

  // La vuelta: cerca del final del primer conjunto sigue corriendo, y al
  // pasarlo vuelve a 0 y a avanzar, sin saltos intermedios.
  const conjunto = await pista(page).evaluate((ul) => {
    const li = ul.querySelectorAll("li");
    const copia = ul.querySelectorAll("li[data-copia]")[0] as HTMLElement;
    return copia.offsetLeft - (li[0] as HTMLElement).offsetLeft;
  });
  await pista(page).evaluate((ul, v) => (ul.scrollLeft = v), conjunto - 120);
  await expect.poll(() => posicion(page), { timeout: 5000 }).toBeLessThan(conjunto / 2);
  expect(await posicion(page)).toBeLessThan(300);
});

test("el botón de pausa lo detiene y reanudar lo vuelve a mover", async ({ page }) => {
  test.setTimeout(40_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  await abrirPortada(page);
  await page.mouse.move(2, 2);
  await expect.poll(() => posicion(page), { timeout: 12_000 }).toBeGreaterThan(20);

  await page.getByRole("button", { name: "Pausar el carrusel de destacados" }).click();
  await expect(
    page.getByRole("button", { name: "Reanudar el carrusel de destacados" }),
  ).toBeVisible();
  await page.mouse.move(2, 2);
  await page.waitForTimeout(300);
  const quieto = await posicion(page);
  await page.waitForTimeout(3000);
  expect(await posicion(page)).toBe(quieto);

  await page.getByRole("button", { name: "Reanudar el carrusel de destacados" }).click();
  await page.mouse.move(2, 2);
  await expect.poll(() => posicion(page), { timeout: 5000 }).toBeGreaterThan(quieto + 20);
});

test("con el puntero encima sigue avanzando", async ({ page }) => {
  test.setTimeout(40_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const carrusel = await abrirPortada(page);
  const caja = (await carrusel.boundingBox())!;
  await page.mouse.move(caja.x + caja.width / 2, caja.y + 40);
  await expect.poll(() => posicion(page), { timeout: 12_000 }).toBeGreaterThan(20);
  const antes = await posicion(page);
  await page.waitForTimeout(2000);
  expect(await posicion(page)).toBeGreaterThan(antes + 60);
});

test("un clic detiene el avance; arrastrar además desliza la pista sin abrir el producto", async ({
  page,
}) => {
  test.setTimeout(40_000);
  await page.setViewportSize({ width: 1280, height: 800 });
  const carrusel = await abrirPortada(page);
  const caja = (await carrusel.boundingBox())!;
  const x = caja.x + caja.width / 2;
  const y = caja.y + 40; // dentro de la tarjeta
  await page.mouse.move(x, y);
  await expect.poll(() => posicion(page), { timeout: 12_000 }).toBeGreaterThan(20);

  // Arrastrar a la izquierda 300 px: la pista avanza ~300 px.
  const antes = await posicion(page);
  await page.mouse.down();
  await page.mouse.move(x - 150, y, { steps: 5 });
  await page.mouse.move(x - 300, y, { steps: 5 });
  await page.mouse.up();
  const despues = await posicion(page);
  // Al apretar, la pista pasa a la misma vista un conjunto más adelante para
  // tener recorrido hacia la izquierda: lo que cuenta es el avance módulo ese ancho.
  const conjunto = await pista(page).evaluate((ul) => {
    const primera = ul.querySelector("li") as HTMLElement;
    const copia = ul.querySelector("li[data-copia]") as HTMLElement;
    return copia.offsetLeft - primera.offsetLeft;
  });
  const avance = (((despues - antes) % conjunto) + conjunto) % conjunto;
  expect(avance).toBeGreaterThan(250);
  expect(avance).toBeLessThan(400);
  // Un arrastre no es un clic: sigue en la portada.
  expect(new URL(page.url()).pathname).toBe("/");

  // Y queda detenido unos segundos.
  await page.waitForTimeout(300);
  const quieto = await posicion(page);
  await page.waitForTimeout(2500);
  expect(await posicion(page)).toBe(quieto);
});

test.describe("cabecera del carrusel", () => {
  for (const ancho of [375, 640, 768, 918, 1024, 1280, 1600]) {
    test(`a ${ancho} px título y controles van en una fila, y los controles a la derecha`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: ancho, height: 800 });
      await abrirPortada(page);
      const seccion = page.locator("section", {
        has: page.getByRole("heading", { name: "Destacados" }),
      });
      const titulo = (await seccion.getByRole("heading", { name: "Destacados" }).boundingBox())!;
      const pausa = (await seccion
        .getByRole("button", { name: /el carrusel de destacados/ })
        .boundingBox())!;
      const leyenda = (await seccion
        .getByText("Precios en quetzales, IVA incluido")
        .boundingBox())!;
      const pista_ = (await pista(page).boundingBox())!;

      // Misma fila: el centro de los botones cae dentro de la altura del título.
      const centro = pausa.y + pausa.height / 2;
      expect(centro).toBeGreaterThan(titulo.y);
      expect(centro).toBeLessThan(titulo.y + titulo.height);

      // Los controles terminan donde termina la pista (a la derecha).
      const ultimo = (await seccion
        .getByRole("button", {
          name: ancho >= 640 ? "Destacados siguientes" : /el carrusel de destacados/,
        })
        .boundingBox())!;
      expect(Math.abs(ultimo.x + ultimo.width - (pista_.x + pista_.width))).toBeLessThan(2);

      // La leyenda: a la derecha del título desde lg; debajo de él antes.
      if (ancho >= 1024) {
        expect(leyenda.x).toBeGreaterThan(titulo.x + titulo.width);
        expect(leyenda.x + leyenda.width).toBeLessThan(pausa.x);
      } else {
        expect(leyenda.y).toBeGreaterThan(titulo.y + titulo.height - 2);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        ancho,
      );
    });
  }
});

test.describe("con movimiento reducido", () => {
  test.use({ contextOptions: { reducedMotion: "reduce" } });

  test("no pasa solo y no ofrece pausa, pero las flechas siguen funcionando", async ({ page }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    await abrirPortada(page);
    await expect(page.getByRole("button", { name: /el carrusel de destacados/ })).toHaveCount(0);
    await page.mouse.move(2, 2);
    await page.waitForTimeout(7000);
    expect(await posicion(page)).toBeLessThan(5);
    await page.getByRole("button", { name: "Destacados siguientes" }).click();
    expect(await reposo(page)).toBeGreaterThan(1000);
  });
});

test("a 375 px no desborda la página y muestra una tarjeta y media", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await abrirPortada(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  const ancho = await pista(page)
    .locator("li")
    .first()
    .evaluate((li) => li.getBoundingClientRect().width);
  expect(ancho).toBeGreaterThan(200);
  expect(ancho).toBeLessThan(300);
});
