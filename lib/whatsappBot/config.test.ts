import test from "node:test";
import assert from "node:assert/strict";

import {
  configInicial,
  configValida,
  costoAproximado,
  enListaDePrueba,
  leerEntornoBot,
  soloDigitos,
} from "./config.ts";

const completo = {
  WHATSAPP_BOT_ENABLED: "true",
  ZERNIO_API_KEY: "sk_x",
  ZERNIO_ACCOUNT_ID: "acc1",
  ZERNIO_WEBHOOK_SECRET: "whsec_x",
};

test("configInicial: por defecto Sonnet 5.5 con esfuerzo bajo", () => {
  assert.deepEqual(configInicial({}), { modelo: "claude-sonnet-5-5", esfuerzo: "low" });
  assert.deepEqual(configInicial({ WHATSAPP_BOT_MODEL: "claude-opus-5-5" }), {
    modelo: "claude-sonnet-5-5",
    esfuerzo: "low",
  });
  assert.deepEqual(
    configInicial({ WHATSAPP_BOT_MODEL: "claude-haiku-5-5", WHATSAPP_BOT_EFFORT: "high" }),
    { modelo: "claude-haiku-5-5", esfuerzo: "high" },
  );
});

test("configValida acepta lo permitido y rechaza lo demás", () => {
  assert.deepEqual(configValida({ modelo: "claude-haiku-5-5", esfuerzo: "medium" }), {
    modelo: "claude-haiku-5-5",
    esfuerzo: "medium",
  });
  assert.equal(configValida({ modelo: "claude-opus-5-5", esfuerzo: "low" }), null);
  assert.equal(configValida({ modelo: "claude-haiku-5-5", esfuerzo: "max" }), null);
  assert.equal(configValida("x"), null);
  assert.equal(configValida(null), null);
});

test("el mismo número escrito distinto se reconoce", () => {
  const e = leerEntornoBot({
    ...completo,
    WHATSAPP_BOT_NUMEROS_PRUEBA: "+502 5295-5555, 50211112222",
  })!;
  assert.deepEqual(e.numerosPrueba, ["50252955555", "50211112222"]);
  assert.equal(enListaDePrueba("50252955555", e.numerosPrueba), true);
  assert.equal(enListaDePrueba("50299998888", e.numerosPrueba), false);
  assert.equal(enListaDePrueba("50299998888", null), true);
  assert.equal(soloDigitos("+502 5295-5555"), "50252955555");
});

test("leerEntornoBot: con las tres de Zernio → apiKey, accountId y webhookSecret", () => {
  assert.deepEqual(leerEntornoBot(completo), {
    habilitado: true,
    apiKey: "sk_x",
    accountId: "acc1",
    webhookSecret: "whsec_x",
    numerosPrueba: null,
  });
});

test("leerEntornoBot: falta o está vacía cualquiera de las tres → null", () => {
  for (const clave of ["ZERNIO_API_KEY", "ZERNIO_ACCOUNT_ID", "ZERNIO_WEBHOOK_SECRET"]) {
    assert.equal(leerEntornoBot({ ...completo, [clave]: "" }), null, `${clave} vacía`);
    assert.equal(leerEntornoBot({ ...completo, [clave]: undefined }), null, `${clave} ausente`);
  }
  assert.equal(leerEntornoBot({}), null);
});

test("leerEntornoBot: las variables de Meta ya no bastan → null", () => {
  assert.equal(
    leerEntornoBot({
      WHATSAPP_BOT_ENABLED: "true",
      WHATSAPP_ACCESS_TOKEN: "token",
      WHATSAPP_PHONE_NUMBER_ID: "123",
      WHATSAPP_APP_SECRET: "secreto",
      WHATSAPP_VERIFY_TOKEN: "verificar",
    }),
    null,
  );
});

test("leerEntornoBot: habilitado y lista de prueba", () => {
  const e = leerEntornoBot(completo)!;
  assert.equal(e.habilitado, true);
  assert.equal(e.numerosPrueba, null);
  assert.equal(leerEntornoBot({ ...completo, WHATSAPP_BOT_ENABLED: "false" })!.habilitado, false);
  assert.equal(
    leerEntornoBot({ ...completo, WHATSAPP_BOT_NUMEROS_PRUEBA: " , " })!.numerosPrueba,
    null,
  );
});

test("costoAproximado", () => {
  assert.equal(
    costoAproximado({ modelo: "claude-haiku-5-5", esfuerzo: "low" }),
    "~US$0.001 por respuesta",
  );
  assert.equal(
    costoAproximado({ modelo: "claude-sonnet-5-5", esfuerzo: "low" }),
    "~US$0.01–0.02 por respuesta",
  );
  assert.equal(
    costoAproximado({ modelo: "claude-sonnet-5-5", esfuerzo: "high" }),
    "~US$0.01–0.02 por respuesta (más con esfuerzo alto)",
  );
});
