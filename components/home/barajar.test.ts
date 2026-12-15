import test from "node:test";
import assert from "node:assert/strict";

import { barajar } from "./barajar.ts";

test("barajar: es una permutación de 0…n-1, sin repetir ni perder ninguno", () => {
  for (const n of [0, 1, 2, 7, 78]) {
    const orden = barajar(n);
    assert.equal(orden.length, n);
    assert.deepEqual(
      [...orden].sort((a, b) => a - b),
      Array.from({ length: n }, (_, i) => i),
    );
  }
});

test("barajar: con un azar fijo da siempre el mismo orden", () => {
  const sinAzar = () => 0;
  assert.deepEqual(barajar(5, sinAzar), barajar(5, sinAzar));
});

test("barajar: con el azar real casi nunca deja los 78 en su lugar", () => {
  const identidad = Array.from({ length: 78 }, (_, i) => i);
  let iguales = 0;
  for (let i = 0; i < 20; i += 1) {
    if (barajar(78).every((valor, indice) => valor === identidad[indice])) iguales += 1;
  }
  assert.equal(iguales, 0);
});

test("barajar: todos los lugares pueden salir (no queda sesgado hacia uno)", () => {
  // En 3 elementos hay 6 órdenes posibles; con 600 intentos tienen que salir los 6.
  const vistos = new Set<string>();
  for (let i = 0; i < 600; i += 1) vistos.add(barajar(3).join());
  assert.equal(vistos.size, 6);
});
