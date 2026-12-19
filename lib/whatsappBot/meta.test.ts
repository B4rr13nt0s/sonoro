import test from "node:test";
import assert from "node:assert/strict";

import type { EntornoBot } from "./config.ts";
import { enviarTexto, GRAPH_VERSION } from "./meta.ts";

const entorno: EntornoBot = {
  habilitado: true,
  accessToken: "token-de-prueba",
  phoneNumberId: "123456",
  appSecret: "secreto",
  verifyToken: "verificar",
  numerosPrueba: null,
};

function conFetch(respuesta: Response) {
  const llamadas: { url: string; init: RequestInit }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    llamadas.push({ url: String(url), init: init ?? {} });
    return respuesta;
  }) as typeof fetch;
  return { llamadas, restaurar: () => (globalThis.fetch = original) };
}

test("GRAPH_VERSION tiene la forma vNN.0", () => {
  assert.match(GRAPH_VERSION, /^v\d+\.0$/);
});

test("enviarTexto: URL, cabeceras, cuerpo y id devuelto", async () => {
  const f = conFetch(
    new Response(JSON.stringify({ messages: [{ id: "wamid.ABC" }] }), { status: 200 }),
  );
  try {
    const id = await enviarTexto("50252955555", "Hola", entorno);
    assert.equal(id, "wamid.ABC");
    assert.equal(f.llamadas.length, 1);
    const { url, init } = f.llamadas[0];
    assert.equal(url, `https://graph.facebook.com/${GRAPH_VERSION}/123456/messages`);
    assert.equal(init.method, "POST");
    const cabeceras = new Headers(init.headers);
    assert.equal(cabeceras.get("authorization"), "Bearer token-de-prueba");
    assert.equal(cabeceras.get("content-type"), "application/json");
    assert.deepEqual(JSON.parse(String(init.body)), {
      messaging_product: "whatsapp",
      to: "50252955555",
      type: "text",
      text: { body: "Hola", preview_url: true },
    });
    assert.ok(init.signal, "lleva un tiempo límite");
  } finally {
    f.restaurar();
  }
});

test("enviarTexto: sin id en la respuesta devuelve null", async () => {
  const f = conFetch(new Response(JSON.stringify({}), { status: 200 }));
  try {
    assert.equal(await enviarTexto("50252955555", "Hola", entorno), null);
  } finally {
    f.restaurar();
  }
});

test("enviarTexto: lanza si Meta no responde 2xx, sin el token ni el texto en el error", async () => {
  const f = conFetch(new Response(JSON.stringify({ error: { message: "x" } }), { status: 400 }));
  try {
    await assert.rejects(enviarTexto("50252955555", "texto secreto", entorno), (error: Error) => {
      assert.match(error.message, /400/);
      assert.doesNotMatch(error.message, /token-de-prueba|texto secreto|50252955555/);
      return true;
    });
  } finally {
    f.restaurar();
  }
});

test("enviarTexto: a un BSUID va en `recipient`, sin `to`", async () => {
  const f = conFetch(new Response(JSON.stringify({ messages: [{ id: "w" }] }), { status: 200 }));
  try {
    await enviarTexto("GT.13491208655302741918", "Hola", entorno);
    assert.deepEqual(JSON.parse(String(f.llamadas[0].init.body)), {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      recipient: "GT.13491208655302741918",
      type: "text",
      text: { body: "Hola", preview_url: true },
    });
  } finally {
    f.restaurar();
  }
});
