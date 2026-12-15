// «Ver productos» de la portada lleva a /catalogo, que abre por relevancia.
// Contra el catálogo REAL: el negocio cambia qué es `destacado` en el libro, y
// lo que se promete —todos los destacados primero, luego los demás— tiene que
// seguir cumpliéndose sin tocar este archivo.
import test from "node:test";
import assert from "node:assert/strict";

import { listProducts } from "./index.ts";
import { ORDEN_DEFECTO } from "./types.ts";

// `orden` explícito, como lo pasa app/catalogo/page.tsx (parseOrden → ORDEN_DEFECTO).
const TODOS = { activo: true, orden: ORDEN_DEFECTO, pageSize: Number.MAX_SAFE_INTEGER } as const;

test("/catalogo (orden por defecto): todos los destacados salen antes que cualquier otro", async () => {
  const { items } = await listProducts(TODOS);
  const destacados = items.filter((p) => p.destacado).length;
  assert.ok(destacados > 0, "el catálogo no trae destacados");
  assert.ok(destacados < items.length, "todos los productos son destacados");
  assert.deepEqual(
    items.slice(0, destacados).filter((p) => !p.destacado),
    [],
    "hay un producto que no es destacado entre los primeros",
  );
  assert.deepEqual(
    items.slice(destacados).filter((p) => p.destacado),
    [],
    "hay un destacado después de los demás",
  );
});

test("la portada recibe TODOS los destacados activos, no solo seis", async () => {
  const { items, total } = await listProducts({ ...TODOS, destacado: true });
  const todos = await listProducts(TODOS);
  assert.equal(total, todos.items.filter((p) => p.destacado).length);
  assert.equal(items.length, total);
});
