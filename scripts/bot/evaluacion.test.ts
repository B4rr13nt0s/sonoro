import assert from "node:assert/strict";
import test from "node:test";

import { CONVERSACIONES, conversacionesElegidas, costoUsd, leerArgumentos } from "./evaluacion.ts";

test("sin argumentos: la configuración inicial del entorno, todas las conversaciones", () => {
  const r = leerArgumentos([], {});
  assert.ok(!("error" in r));
  assert.deepEqual(r.config, { modelo: "claude-sonnet-5-5", esfuerzo: "low" });
  assert.equal(r.solo, null);
  assert.equal(conversacionesElegidas(r.solo).length, CONVERSACIONES.length);

  const env = leerArgumentos([], { WHATSAPP_BOT_MODEL: "claude-haiku-5-5" });
  assert.ok(!("error" in env));
  assert.equal(env.config.modelo, "claude-haiku-5-5");
});

test("--clave valor y --clave=valor; los argumentos mandan sobre el entorno", () => {
  const r = leerArgumentos(
    ["--modelo", "claude-haiku-5-5", "--esfuerzo=medium", "--solo", "mazda-sin-caja, descuento"],
    { WHATSAPP_BOT_MODEL: "claude-sonnet-5-5" },
  );
  assert.ok(!("error" in r));
  assert.deepEqual(r.config, { modelo: "claude-haiku-5-5", esfuerzo: "medium" });
  assert.deepEqual(r.solo, ["mazda-sin-caja", "descuento"]);
  assert.deepEqual(
    conversacionesElegidas(r.solo).map((c) => c.id),
    ["mazda-sin-caja", "descuento"],
  );
});

test("lo inválido es un error, no una corrida a medias", () => {
  for (const argv of [
    ["--modelo", "claude-opus-5-5"],
    ["--esfuerzo", "max"],
    ["--modelo"],
    ["--modelo", "--esfuerzo", "low"],
    ["--solo", "no-existe"],
    ["--solo="],
    ["--rapido"],
  ]) {
    assert.ok("error" in leerArgumentos(argv, {}), argv.join(" "));
  }
});

test("las conversaciones: ids únicos, todas con turnos y qué revisar", () => {
  const ids = CONVERSACIONES.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of CONVERSACIONES) {
    assert.ok(c.turnos.length > 0 && c.turnos.every((t) => t.trim()), c.id);
    assert.ok(c.espera.trim(), c.id);
  }
});

test("costo a precios de lista, con caché", () => {
  const uso = {
    input_tokens: 1_000_000,
    output_tokens: 1_000_000,
    cache_creation_input_tokens: 1_000_000,
    cache_read_input_tokens: 1_000_000,
  };
  assert.equal(costoUsd("claude-sonnet-5-5", [uso]), 2 + 10 + 2.5 + 0.1);
  assert.ok(Math.abs(costoUsd("claude-haiku-5-5", [uso]) - (0.1 + 0.5 + 0.125 + 0.01)) < 1e-12);
  assert.equal(
    costoUsd("claude-sonnet-5-5", [
      { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: null },
    ]),
    0,
  );
});
