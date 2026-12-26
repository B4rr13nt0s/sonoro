import test from "node:test";
import assert from "node:assert/strict";

import { marcasSinRedireccion, slugsSinRedireccion } from "./slugs.ts";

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

test("una marca renombrada sin redirección frena; una que se quedó sin activos, no", () => {
  const m = (sku: string, marca: string, activo = true) => ({ sku, marca, activo });
  const antes = [m("A", "Memphis"), m("B", "Focal")];
  const renombrada = [m("A", "Memphis Audio"), m("B", "Focal")];
  assert.deepEqual(marcasSinRedireccion(antes, renombrada, new Set()), [
    { antes: "memphis", despues: "memphis-audio" },
  ]);
  assert.deepEqual(marcasSinRedireccion(antes, renombrada, new Set(["memphis"])), []);
  assert.deepEqual(
    marcasSinRedireccion(antes, [m("A", "Memphis"), m("B", "Focal", false)], new Set()),
    [],
  );
  // Un nombre mal escrito que alcanzó a salir se corrige sin 301.
  assert.deepEqual(
    marcasSinRedireccion([m("A", "Fosgate")], [m("A", "Rockford Fosgate")], new Set()),
    [],
  );
  // Renombrada en un producto que queda inactivo.
  assert.deepEqual(
    marcasSinRedireccion([m("B", "Focal")], [m("B", "Focal Audio", false)], new Set()),
    [],
  );
});
