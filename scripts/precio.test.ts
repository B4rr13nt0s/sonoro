import test from "node:test";
import assert from "node:assert/strict";

import { precioACents, textoDePrecio } from "./precio.ts";

test("precioACents convierte sin imprecisión de punto flotante", () => {
  assert.equal(precioACents("1350.29"), 135029);
  assert.equal(precioACents("0.01"), 1);
  assert.equal(precioACents("99999.99"), 9999999);
  assert.equal(precioACents("4000"), 400000);
  assert.equal(precioACents("4000.5"), 400050);
});

test("textoDePrecio quita el ruido de una fórmula de la hoja, no un tercer decimal", () => {
  assert.equal(precioACents(textoDePrecio(1180 * 1.12)), 132160);
  assert.equal(precioACents(textoDePrecio(100 * 1.12)), 11200);
  assert.equal(precioACents(textoDePrecio(2450)), 245000);
  assert.throws(() => precioACents(textoDePrecio(10.999)));
  assert.throws(() => precioACents(textoDePrecio(-5)));
});
