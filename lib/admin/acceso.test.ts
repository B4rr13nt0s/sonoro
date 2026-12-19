import test from "node:test";
import assert from "node:assert/strict";

import { PESTANAS_ADMIN, contrasenaAdmin, rutaDePestana } from "./acceso.ts";

test("las dos pestañas cuelgan de /admin, donde viaja la cookie", () => {
  assert.deepEqual(
    PESTANAS_ADMIN.map((p) => p.ruta),
    ["/admin/cotizador", "/admin/bot"],
  );
});

test("rutaDePestana: solo rutas de la lista, nunca lo que mande el formulario", () => {
  assert.equal(rutaDePestana("bot"), "/admin/bot");
  assert.equal(rutaDePestana("cotizador"), "/admin/cotizador");
  for (const ajeno of ["https://otro.sitio", "//otro.sitio", "constructor", "", null, undefined]) {
    assert.equal(rutaDePestana(ajeno), "/admin/cotizador", String(ajeno));
  }
});

test("solo cuenta ADMIN_PASSWORD: las contraseñas de antes no abren nada", () => {
  assert.equal(contrasenaAdmin({ ADMIN_PASSWORD: "una-contrasena-larga" }), "una-contrasena-larga");
  assert.equal(contrasenaAdmin({ ADMIN_PASSWORD: "corta" }), null);
  const viejas = { COTIZADOR_PASSWORD: "la-del-cotizador-vieja", BOT_PASSWORD: "la-del-bot-vieja" };
  assert.equal(contrasenaAdmin(viejas), null);
});
