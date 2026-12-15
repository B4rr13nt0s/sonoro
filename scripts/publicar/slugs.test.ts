import test from "node:test";
import assert from "node:assert/strict";

import { slugsSinRedireccion } from "./slugs.ts";

const p = (sku: string, slug: string) => ({ sku, slug, nombre: `N ${sku}` });

test("sin cambios de slug no frena", () => {
  assert.deepEqual(slugsSinRedireccion([p("A", "a")], [p("A", "a")], new Set()), []);
});

test("slug cambiado sin redirección frena", () => {
  assert.deepEqual(slugsSinRedireccion([p("A", "a")], [p("A", "a2")], new Set()), [
    { sku: "A", nombre: "N A", antes: "a", despues: "a2" },
  ]);
});

test("slug cambiado con redirección no frena", () => {
  assert.deepEqual(slugsSinRedireccion([p("A", "a")], [p("A", "a2")], new Set(["a"])), []);
});

test("producto nuevo o que ya no viene no cuenta como cambio", () => {
  assert.deepEqual(slugsSinRedireccion([p("A", "a")], [p("B", "b")], new Set()), []);
});
