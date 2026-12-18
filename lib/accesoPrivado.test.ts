import test from "node:test";
import assert from "node:assert/strict";

import {
  ACCESO_BOT,
  ACCESO_COTIZADOR,
  estadoAccesoPrivado,
  firmarSesionPrivada,
} from "./accesoPrivado.ts";
import { firmarSesion } from "./cotizador/sesion.ts";

const AHORA = 1_800_000_000;
const CLAVE_COTIZADOR = "contrasena-del-cotizador";
const CLAVE_BOT = "contrasena-del-bot-larga";

// Las cookies que mandaría un navegador, por nombre.
const cookies =
  (valores: Record<string, string>) =>
  (nombre: string): string | undefined =>
    valores[nombre];

test("los dos accesos son los del diseño", () => {
  assert.deepEqual(ACCESO_COTIZADOR, {
    cookie: "cotizador",
    variable: "COTIZADOR_PASSWORD",
    ruta: "/cotizador",
  });
  assert.deepEqual(ACCESO_BOT, { cookie: "bot", variable: "BOT_PASSWORD", ruta: "/bot" });
});

test("la sesión del cotizador se firma igual que antes: las cookies vigentes siguen valiendo", () => {
  assert.equal(
    firmarSesionPrivada(ACCESO_COTIZADOR, CLAVE_COTIZADOR, AHORA),
    firmarSesion(CLAVE_COTIZADOR, AHORA),
  );
  const env = { COTIZADOR_PASSWORD: CLAVE_COTIZADOR };
  const vieja = cookies({ cotizador: firmarSesion(CLAVE_COTIZADOR, AHORA) });
  assert.equal(estadoAccesoPrivado(ACCESO_COTIZADOR, env, vieja, AHORA), "abierta");
});

test("cada acceso lee SU variable: sin BOT_PASSWORD /bot está cerrada aunque haya la del cotizador", () => {
  const env = { COTIZADOR_PASSWORD: CLAVE_COTIZADOR };
  assert.equal(estadoAccesoPrivado(ACCESO_BOT, env, cookies({}), AHORA), "cerrada");
  assert.equal(estadoAccesoPrivado(ACCESO_COTIZADOR, env, cookies({}), AHORA), "formulario");

  const soloBot = { BOT_PASSWORD: CLAVE_BOT };
  assert.equal(estadoAccesoPrivado(ACCESO_COTIZADOR, soloBot, cookies({}), AHORA), "cerrada");
  assert.equal(estadoAccesoPrivado(ACCESO_BOT, soloBot, cookies({}), AHORA), "formulario");
});

test("una BOT_PASSWORD corta deja /bot cerrada, como el cotizador", () => {
  assert.equal(
    estadoAccesoPrivado(ACCESO_BOT, { BOT_PASSWORD: "corta" }, cookies({}), AHORA),
    "cerrada",
  );
});

test("con contraseñas distintas, la cookie del cotizador no abre /bot y al revés", () => {
  const env = { COTIZADOR_PASSWORD: CLAVE_COTIZADOR, BOT_PASSWORD: CLAVE_BOT };
  const deCotizador = firmarSesionPrivada(ACCESO_COTIZADOR, CLAVE_COTIZADOR, AHORA);
  const deBot = firmarSesionPrivada(ACCESO_BOT, CLAVE_BOT, AHORA);

  // Cada una abre lo suyo...
  assert.equal(estadoAccesoPrivado(ACCESO_BOT, env, cookies({ bot: deBot }), AHORA), "abierta");
  assert.equal(
    estadoAccesoPrivado(ACCESO_COTIZADOR, env, cookies({ cotizador: deCotizador }), AHORA),
    "abierta",
  );
  // ...y no lo del otro, ni con el nombre de cookie cambiado.
  assert.equal(
    estadoAccesoPrivado(ACCESO_BOT, env, cookies({ cotizador: deCotizador }), AHORA),
    "formulario",
  );
  assert.equal(
    estadoAccesoPrivado(ACCESO_BOT, env, cookies({ bot: deCotizador }), AHORA),
    "formulario",
  );
  assert.equal(
    estadoAccesoPrivado(ACCESO_COTIZADOR, env, cookies({ cotizador: deBot }), AHORA),
    "formulario",
  );
});

test("con la MISMA contraseña en las dos variables, una cookie tampoco abre la otra ruta", () => {
  const misma = "la-misma-para-las-dos";
  const env = { COTIZADOR_PASSWORD: misma, BOT_PASSWORD: misma };
  const deCotizador = firmarSesionPrivada(ACCESO_COTIZADOR, misma, AHORA);
  const deBot = firmarSesionPrivada(ACCESO_BOT, misma, AHORA);
  assert.notEqual(deCotizador, deBot);
  assert.equal(
    estadoAccesoPrivado(ACCESO_BOT, env, cookies({ bot: deCotizador }), AHORA),
    "formulario",
  );
  assert.equal(
    estadoAccesoPrivado(ACCESO_COTIZADOR, env, cookies({ cotizador: deBot }), AHORA),
    "formulario",
  );
});
