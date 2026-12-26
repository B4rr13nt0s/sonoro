// El catálogo llega DESPUÉS de montar (lib/cart/catalogo.ts): cuándo se pide,
// qué se ve mientras tanto y qué pasa si no llega.
import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";

import { CartProvider, useCart } from "./context.ts";
import { CART_STORAGE_KEY, loadCart } from "./storage.ts";
import { SCHEMA_VERSION, type CatalogoSku } from "./types.ts";

const FECHA = "2026-12-21T10:00:00.000Z";
const CATALOGO: CatalogoSku[] = [
  { sku: "SUBIO", activo: true, disponibilidad: "disponible", precioCents: 245000 },
  { sku: "AGOTADO", activo: true, disponibilidad: "agotado", precioCents: 145000 },
];
const linea = (sku: string, unitPriceCents: number) => ({
  sku,
  qty: 1,
  unitPriceCents,
  currency: "GTQ" as const,
  nombreSnapshot: sku,
  imagenSnapshot: null,
  addedAt: FECHA,
});

async function montar(
  t: TestContext,
  items: ReturnType<typeof linea>[],
  cargarCatalogo: () => Promise<CatalogoSku[]>,
) {
  const dom = new JSDOM("<div id='root'></div>", { url: "http://localhost/" });
  const claves = ["window", "document", "navigator", "IS_REACT_ACT_ENVIRONMENT"];
  const originales = claves.map((c) => Object.getOwnPropertyDescriptor(globalThis, c));
  const valores = [dom.window, dom.window.document, dom.window.navigator, true];
  claves.forEach((clave, i) =>
    Object.defineProperty(globalThis, clave, {
      value: valores[i],
      configurable: true,
      writable: true,
    }),
  );
  if (items.length > 0) {
    dom.window.localStorage.setItem(
      CART_STORAGE_KEY,
      JSON.stringify({ schemaVersion: SCHEMA_VERSION, items, createdAt: FECHA, updatedAt: FECHA }),
    );
  }

  const estado: { valor: ReturnType<typeof useCart> | null } = { valor: null };
  function Sonda() {
    estado.valor = useCart();
    return null;
  }
  const root = createRoot(dom.window.document.getElementById("root") as HTMLElement);
  await act(async () => {
    root.render(
      // eslint-disable-next-line react/no-children-prop
      createElement(CartProvider, { cargarCatalogo, children: createElement(Sonda) }),
    );
  });
  t.after(async () => {
    await act(async () => root.unmount());
    claves.forEach((clave, i) => {
      const original = originales[i];
      if (original) Object.defineProperty(globalThis, clave, original);
      else Reflect.deleteProperty(globalThis, clave);
    });
  });
  return () => {
    if (!estado.valor) throw new Error("el provider no montó");
    return estado.valor;
  };
}

test("con algo en el carrito, baja el catálogo una vez y corrige al llegar", async (t) => {
  let pedidos = 0;
  let entregar: (catalogo: CatalogoSku[]) => void = () => {};
  const carrito = await montar(t, [linea("SUBIO", 200000), linea("AGOTADO", 145000)], () => {
    pedidos += 1;
    return new Promise((resolver) => (entregar = resolver));
  });

  // Mientras no llega: lo guardado, sin avisos inventados.
  assert.equal(carrito().hydrated, true);
  assert.equal(carrito().catalogoListo, false);
  assert.equal(carrito().itemCount, 2);
  assert.deepEqual(carrito().cambios, []);
  // Y descartar no puede guardar una «corrección» sin catálogo.
  await act(async () => carrito().descartarCambios());
  assert.equal(loadCart().items.length, 2);

  await act(async () => entregar(CATALOGO));
  assert.equal(carrito().catalogoListo, true);
  assert.deepEqual(
    carrito().items.map((i) => [i.sku, i.unitPriceCents]),
    [["SUBIO", 245000]],
  );
  assert.deepEqual(
    carrito().cambios.map((c) => c.tipo),
    ["precio_actualizado", "eliminado_agotado"],
  );
  // Corregir no reescribe lo guardado: eso lo hace /carrito al avisar.
  assert.equal(loadCart().items.length, 2);
  assert.equal(pedidos, 1);
});

test("con el carrito vacío no baja nada; al agregar el primero, sí", async (t) => {
  let pedidos = 0;
  const carrito = await montar(t, [], async () => {
    pedidos += 1;
    return CATALOGO;
  });
  assert.equal(pedidos, 0);

  let agregadas = 0;
  await act(async () => {
    agregadas = carrito().addItem(linea("SUBIO", 245000));
  });
  assert.equal(agregadas, 1, "sin catálogo todavía, la línea entra");
  assert.equal(pedidos, 1);
  assert.equal(carrito().itemCount, 1);

  // Con el catálogo ya presente, la regla de siempre: lo agotado no entra.
  await act(async () => {
    agregadas = carrito().addItem(linea("AGOTADO", 145000));
  });
  assert.equal(agregadas, 0);
});

test("si la descarga falla, el carrito queda como estaba; /carrito trae el suyo", async (t) => {
  const carrito = await montar(t, [linea("SUBIO", 200000)], () =>
    Promise.reject(new Error("sin red")),
  );
  assert.equal(carrito().itemCount, 1);
  assert.equal(carrito().catalogoListo, false);
  assert.deepEqual(carrito().cambios, []);

  await act(async () => carrito().recibirCatalogo(CATALOGO));
  assert.equal(carrito().catalogoListo, true);
  assert.equal(carrito().items[0].unitPriceCents, 245000);
});

test("si la última descarga falló, lo que el catálogo no conoce no se da por retirado", async (t) => {
  const carrito = await montar(t, [linea("RECIEN-PUBLICADO", 50000), linea("SUBIO", 200000)], () =>
    Promise.reject(new Error("sin red")),
  );
  await act(async () => {
    carrito().recibirCatalogo(CATALOGO);
    carrito().marcarSinDescarga(true);
  });
  // El precio que sí se conoce se corrige igual.
  assert.deepEqual(
    carrito().cambios.map((c) => c.tipo),
    ["precio_actualizado"],
  );
  await act(async () => carrito().descartarCambios());
  assert.deepEqual(
    loadCart().items.map((i) => [i.sku, i.unitPriceCents]),
    [
      ["RECIEN-PUBLICADO", 50000],
      ["SUBIO", 245000],
    ],
  );
  // Con una descarga buena que no lo trae, sí.
  await act(async () => {
    carrito().recibirCatalogo([...CATALOGO]);
    carrito().marcarSinDescarga(false);
  });
  assert.deepEqual(
    carrito().cambios.map((c) => c.tipo),
    ["eliminado_no_existe"],
  );
});
