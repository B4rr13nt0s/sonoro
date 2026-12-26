import test from "node:test";
import assert from "node:assert/strict";

import { bajarCatalogoCarrito, catalogoParaCarrito, RUTA_CATALOGO_CARRITO } from "./catalogo.ts";

const PRODUCTO = {
  sku: "SQ12-D2",
  slug: "sonoro-sq12-d2",
  imagenes: [{ url: "/fotos/productos/a-1200.webp", alt: "a" }],
  activo: false,
  disponibilidad: "disponible" as const,
  precioCents: 245000,
  nombre: "no viaja",
};

test("catalogoParaCarrito: solo los campos del carrito, con los inactivos", () => {
  assert.deepEqual(catalogoParaCarrito([PRODUCTO, { ...PRODUCTO, sku: "B", imagenes: [] }], []), [
    {
      sku: "SQ12-D2",
      slug: "sonoro-sq12-d2",
      foto: "/fotos/productos/a-1200.webp",
      activo: false,
      disponibilidad: "disponible",
      precioCents: 245000,
    },
    {
      sku: "B",
      slug: "sonoro-sq12-d2",
      foto: undefined,
      activo: false,
      disponibilidad: "disponible",
      precioCents: 245000,
    },
  ]);
});

test("catalogoParaCarrito: un código corregido viaja con el producto; un sustituto, no", () => {
  const retirado = { slug: "viejo", nombre: "x", motivo: "x", reemplazo: PRODUCTO.slug };
  const [p] = catalogoParaCarrito(
    [PRODUCTO],
    [
      { ...retirado, sku: "SQ12", codigoCorregido: true },
      { ...retirado, sku: "OTRO" },
    ],
  );
  assert.deepEqual(p.codigosAnteriores, ["SQ12"]);
  assert.equal(p.nombre, PRODUCTO.nombre);
});

// Una lista vacía o rota llegaría a reconcile() y vaciaría el carrito entero
// como «ya no está a la venta».
test("bajarCatalogoCarrito: lanza ante un error, algo que no es lista o una lista vacía", async (t) => {
  const pedidas: string[] = [];
  let respuesta = Response.json([]);
  t.mock.method(globalThis, "fetch", async (url: string) => {
    pedidas.push(url);
    return respuesta;
  });

  await assert.rejects(bajarCatalogoCarrito(), /no trae productos/);
  respuesta = Response.json({ error: "x" });
  await assert.rejects(bajarCatalogoCarrito(), /no trae productos/);
  respuesta = Response.json([{ sku: "A" }], { status: 500 });
  await assert.rejects(bajarCatalogoCarrito(), /500/);

  respuesta = Response.json(catalogoParaCarrito([PRODUCTO], []));
  assert.equal((await bajarCatalogoCarrito())[0].sku, "SQ12-D2");
  assert.deepEqual(new Set(pedidas), new Set([RUTA_CATALOGO_CARRITO]));
});
