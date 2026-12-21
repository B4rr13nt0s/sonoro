import test from "node:test";
import assert from "node:assert/strict";

import type { EntornoBot } from "./config.ts";
import { API_ZERNIO, enviarTexto, numeroOculto } from "./zernio.ts";

const entorno: EntornoBot = {
  habilitado: true,
  apiKey: "clave-de-prueba",
  accountId: "cuenta1",
  webhookSecret: "secreto",
  numerosPrueba: null,
};

const RESPUESTA_OK = {
  conversationId: "conv1",
  messageId: "wamid.X",
  messageIds: ["wamid.X"],
};

function conFetch(respuesta: Response) {
  const llamadas: { url: string; init: RequestInit }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    llamadas.push({ url: String(url), init: init ?? {} });
    return respuesta.clone();
  }) as typeof fetch;
  return { llamadas, restaurar: () => (globalThis.fetch = original) };
}

test("con conversación: POST a /messages, Bearer, JSON, cuerpo { conversationId, message } y devuelve messageId", async () => {
  const f = conFetch(new Response(JSON.stringify(RESPUESTA_OK), { status: 200 }));
  try {
    const id = await enviarTexto({ numero: "50255551234", conversacion: "conv1" }, "Hola", entorno);
    assert.equal(id, "wamid.X");
    assert.equal(f.llamadas.length, 1);
    const { url, init } = f.llamadas[0];
    assert.equal(url, `${API_ZERNIO}/messages`);
    assert.equal(init.method, "POST");
    const cabeceras = new Headers(init.headers);
    assert.equal(cabeceras.get("authorization"), "Bearer clave-de-prueba");
    assert.equal(cabeceras.get("content-type"), "application/json");
    assert.deepEqual(JSON.parse(String(init.body)), { conversationId: "conv1", message: "Hola" });
  } finally {
    f.restaurar();
  }
});

test("Idempotency-Key presente y distinta en dos llamadas", async () => {
  const f = conFetch(new Response(JSON.stringify(RESPUESTA_OK), { status: 200 }));
  try {
    await enviarTexto({ numero: "50255551234", conversacion: "conv1" }, "Hola", entorno);
    await enviarTexto({ numero: "50255551234", conversacion: "conv1" }, "Hola", entorno);
    const claves = f.llamadas.map((l) => new Headers(l.init.headers).get("idempotency-key"));
    assert.ok(claves[0] && claves[1], "las dos llevan clave");
    assert.notEqual(claves[0], claves[1]);
  } finally {
    f.restaurar();
  }
});

test("sin conversación y con teléfono: cuerpo { accountId, to, message }", async () => {
  const f = conFetch(new Response(JSON.stringify(RESPUESTA_OK), { status: 200 }));
  try {
    await enviarTexto({ numero: "50255551234" }, "Hola", entorno);
    assert.deepEqual(JSON.parse(String(f.llamadas[0].init.body)), {
      accountId: "cuenta1",
      to: "50255551234",
      message: "Hola",
    });
  } finally {
    f.restaurar();
  }
});

test("BSUID sin conversación: lanza name «sin_conversacion» y no llama a fetch", async () => {
  const f = conFetch(new Response(JSON.stringify(RESPUESTA_OK), { status: 200 }));
  try {
    await assert.rejects(
      enviarTexto({ numero: "GT.13491208655302741918" }, "Hola", entorno),
      (error: Error) => {
        assert.equal(error.name, "sin_conversacion");
        assert.doesNotMatch(error.message, /GT\.13491208655302741918|Hola|clave-de-prueba/);
        return true;
      },
    );
    assert.equal(f.llamadas.length, 0);
  } finally {
    f.restaurar();
  }
});

test("respuesta sin messageId → null", async () => {
  const f = conFetch(new Response(JSON.stringify({ conversationId: "conv1" }), { status: 200 }));
  try {
    assert.equal(
      await enviarTexto({ numero: "50255551234", conversacion: "conv1" }, "Hola", entorno),
      null,
    );
  } finally {
    f.restaurar();
  }
});

test("4xx/5xx → lanza con estado, error.code y error.type, sin el texto, el número ni la clave", async () => {
  for (const estado of [400, 503]) {
    const f = conFetch(
      new Response(
        JSON.stringify({ error: { code: 1234, type: "invalid_request", message: "x" } }),
        {
          status: estado,
        },
      ),
    );
    try {
      await assert.rejects(
        enviarTexto({ numero: "50255551234" }, "texto secreto", entorno),
        (error: Error) => {
          assert.match(error.message, new RegExp(String(estado)));
          assert.match(error.message, /1234/);
          assert.match(error.message, /invalid_request/);
          assert.doesNotMatch(error.message, /texto secreto|50255551234|clave-de-prueba/);
          return true;
        },
      );
    } finally {
      f.restaurar();
    }
  }
});

test("usa una señal de tiempo límite", async () => {
  const f = conFetch(new Response(JSON.stringify(RESPUESTA_OK), { status: 200 }));
  try {
    await enviarTexto({ numero: "50255551234", conversacion: "conv1" }, "Hola", entorno);
    assert.ok(f.llamadas[0].init.signal, "lleva un tiempo límite");
  } finally {
    f.restaurar();
  }
});

test("numeroOculto deja los últimos 4 dígitos", () => {
  assert.equal(numeroOculto("50255551234"), "…1234");
});
