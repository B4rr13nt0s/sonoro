import test from "node:test";
import assert from "node:assert/strict";

import { telefonoMayoreo } from "./mayoreo.ts";

test("mayoreo: se muestra como se escribió y el enlace lleva el 502", () => {
  assert.deepEqual(telefonoMayoreo("1234-5678"), {
    texto: "1234-5678",
    href: "https://wa.me/50212345678",
  });
  assert.deepEqual(telefonoMayoreo(" +502 1234 5678 "), {
    texto: "+502 1234 5678",
    href: "https://wa.me/50212345678",
  });
});

test("mayoreo: sin variable, o sin un número de Guatemala, no hay teléfono", () => {
  for (const valor of [undefined, "", "   ", "pendiente", "1234"]) {
    assert.equal(telefonoMayoreo(valor), null, String(valor));
  }
});
