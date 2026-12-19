import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { leerEventos, verificarFirma } from "./webhook.ts";

const SECRETO = "secreto-de-prueba";

function firmar(cuerpo: string, secreto = SECRETO): string {
  return "sha256=" + createHmac("sha256", secreto).update(cuerpo, "utf8").digest("hex");
}

function conMensajes(messages: unknown[]) {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA",
        changes: [{ field: "messages", value: { messaging_product: "whatsapp", messages } }],
      },
    ],
  };
}

test("firma válida → true", () => {
  const cuerpo = '{"a":"ñ"}';
  assert.equal(verificarFirma(cuerpo, firmar(cuerpo), SECRETO), true);
});

test("cuerpo alterado, secreto distinto, firma ausente o malformada → false", () => {
  const cuerpo = '{"a":1}';
  const firma = firmar(cuerpo);
  assert.equal(verificarFirma('{"a":2}', firma, SECRETO), false);
  assert.equal(verificarFirma(cuerpo, firma, "otro"), false);
  assert.equal(verificarFirma(cuerpo, null, SECRETO), false);
  assert.equal(verificarFirma(cuerpo, firma.replace("sha256=", "sha1="), SECRETO), false);
  assert.equal(verificarFirma(cuerpo, firma.slice(0, -2), SECRETO), false);
  assert.equal(verificarFirma(cuerpo, "sha256=" + "zz".repeat(32), SECRETO), false);
  assert.equal(verificarFirma(cuerpo, "", SECRETO), false);
});

test("un texto", () => {
  const eventos = leerEventos(
    conMensajes([
      {
        from: "50252955555",
        id: "wamid.1",
        timestamp: "1700000000",
        type: "text",
        text: { body: "Hola" },
      },
    ]),
  );
  assert.deepEqual(eventos, [
    { tipo: "texto", id: "wamid.1", numero: "50252955555", texto: "Hola", ts: 1700000000000 },
  ]);
});

test("respuesta de botón y de lista", () => {
  const eventos = leerEventos(
    conMensajes([
      {
        from: "+502 5295-5555",
        id: "b",
        timestamp: "1700000001",
        type: "interactive",
        interactive: { type: "button_reply", button_reply: { id: "x", title: "Sí" } },
      },
      {
        from: "50252955555",
        id: "l",
        timestamp: "1700000002",
        type: "interactive",
        interactive: { type: "list_reply", list_reply: { id: "y", title: "Opción" } },
      },
    ]),
  );
  assert.deepEqual(
    eventos.map((e) => [e.tipo, e.numero, e.tipo === "texto" ? e.texto : null]),
    [
      ["texto", "50252955555", "Sí"],
      ["texto", "50252955555", "Opción"],
    ],
  );
});

test("audio, imagen y tipos raros → no_texto", () => {
  const eventos = leerEventos(
    conMensajes([
      { from: "1", id: "a", timestamp: "1", type: "audio" },
      { from: "1", id: "i", timestamp: "1", type: "image" },
      { from: "1", id: "v", timestamp: "1", type: "video" },
      { from: "1", id: "d", timestamp: "1", type: "document" },
      { from: "1", id: "u", timestamp: "1", type: "location" },
      { from: "1", id: "s", timestamp: "1", type: "sticker" },
      { from: "1", id: "c", timestamp: "1", type: "contacts" },
      { from: "1", id: "n", timestamp: "1", type: "unsupported" },
    ]),
  );
  assert.deepEqual(
    eventos.map((e) => (e.tipo === "no_texto" ? e.clase : e.tipo)),
    ["audio", "imagen", "video", "documento", "ubicacion", "sticker", "otro", "otro"],
  );
});

test("reacciones y mensajes de grupo se ignoran", () => {
  const eventos = leerEventos(
    conMensajes([
      { from: "1", id: "r", timestamp: "1", type: "reaction", reaction: { emoji: "x" } },
      { from: "1", id: "g", timestamp: "1", type: "text", text: { body: "hola" }, group_id: "G1" },
    ]),
  );
  assert.deepEqual(eventos, []);
});

test("eco de la app: numero es el cliente (to)", () => {
  const eventos = leerEventos({
    entry: [
      {
        changes: [
          {
            field: "smb_message_echoes",
            value: {
              message_echoes: [
                {
                  from: "50255550000",
                  to: "+502 5295 5555",
                  id: "e1",
                  timestamp: "1700000010",
                  type: "text",
                  text: { body: "Buenas" },
                },
                {
                  from: "50255550000",
                  to: "50252955555",
                  id: "e2",
                  timestamp: "1700000011",
                  type: "image",
                },
              ],
            },
          },
        ],
      },
    ],
  });
  assert.deepEqual(eventos, [
    { tipo: "eco", id: "e1", numero: "50252955555", texto: "Buenas", ts: 1700000010000 },
    { tipo: "eco", id: "e2", numero: "50252955555", texto: null, ts: 1700000011000 },
  ]);
});

test("statuses se ignora", () => {
  const eventos = leerEventos({
    entry: [
      { changes: [{ field: "messages", value: { statuses: [{ id: "x", status: "read" }] } }] },
    ],
  });
  assert.deepEqual(eventos, []);
});

test("payload malformado → [] sin excepción", () => {
  assert.deepEqual(leerEventos(null), []);
  assert.deepEqual(leerEventos(undefined), []);
  assert.deepEqual(leerEventos("x"), []);
  assert.deepEqual(leerEventos({ entry: "x" }), []);
  assert.deepEqual(
    leerEventos({
      entry: [null, 1, { changes: "x" }, { changes: [null, { field: "messages", value: 3 }] }],
    }),
    [],
  );
  assert.deepEqual(
    leerEventos(
      conMensajes([
        null,
        5,
        { from: 1, id: "x", type: "text" },
        { from: "1", id: 2, type: "text" },
      ]),
    ),
    [],
  );
});

test("texto sin body o interactive sin título → no_texto otro", () => {
  const eventos = leerEventos(
    conMensajes([
      { from: "1", id: "t", timestamp: "5", type: "text", text: {} },
      {
        from: "1",
        id: "n",
        timestamp: "5",
        type: "interactive",
        interactive: { type: "nfm_reply" },
      },
      {
        from: "1",
        id: "b",
        timestamp: "5",
        type: "interactive",
        interactive: { button_reply: {} },
      },
    ]),
  );
  assert.deepEqual(
    eventos.map((e) => [e.id, e.tipo, e.tipo === "no_texto" ? e.clase : null]),
    [
      ["t", "no_texto", "otro"],
      ["n", "no_texto", "otro"],
      ["b", "no_texto", "otro"],
    ],
  );
});

test("verificarFirma con secreto vacío o no texto → false sin excepción", () => {
  const cuerpo = "{}";
  assert.equal(verificarFirma(cuerpo, firmar(cuerpo, ""), ""), false);
  assert.equal(verificarFirma(cuerpo, firmar(cuerpo), undefined as unknown as string), false);
});

test("timestamp ausente o inválido → hora actual, no 0", () => {
  const antes = Date.now();
  const eventos = leerEventos(
    conMensajes([
      { from: "1", id: "a", type: "text", text: { body: "x" } },
      { from: "1", id: "b", timestamp: "", type: "text", text: { body: "x" } },
      { from: "1", id: "c", timestamp: "abc", type: "text", text: { body: "x" } },
    ]),
  );
  assert.equal(eventos.length, 3);
  for (const e of eventos) assert.ok(e.ts >= antes && e.ts <= Date.now());
});

test("sin dígitos en from/to → se omite el evento", () => {
  const msgs = leerEventos(
    conMensajes([{ from: "abc", id: "a", timestamp: "1", type: "text", text: { body: "x" } }]),
  );
  assert.deepEqual(msgs, []);
  const ecos = leerEventos({
    entry: [
      {
        changes: [
          {
            field: "smb_message_echoes",
            value: { message_echoes: [{ to: "", id: "e", timestamp: "1", type: "text" }] },
          },
        ],
      },
    ],
  });
  assert.deepEqual(ecos, []);
});

// Un cliente con nombre de usuario puede llegar sin número: Meta omite `from`
// (o `to` en los ecos) y lo identifica con su BSUID.
const BSUID = "GT.13491208655302741918";

test("mensaje sin número: el chat es el BSUID", () => {
  const base = { timestamp: "1700000000", from_user_id: BSUID };
  const eventos = leerEventos(
    conMensajes([
      { ...base, id: "a", type: "text", text: { body: "Hola" } },
      { ...base, id: "b", type: "audio", audio: {} },
      { ...base, id: "c", from: "", type: "text", text: { body: "Hola" } },
    ]),
  );
  assert.deepEqual(eventos, [
    { tipo: "texto", id: "a", numero: BSUID, texto: "Hola", ts: 1700000000000 },
    { tipo: "no_texto", id: "b", numero: BSUID, clase: "audio", ts: 1700000000000 },
    { tipo: "texto", id: "c", numero: BSUID, texto: "Hola", ts: 1700000000000 },
  ]);
});

test("con número y BSUID: el chat es el número y el BSUID va aparte", () => {
  const [e] = leerEventos(
    conMensajes([
      {
        id: "a",
        from: "50252955555",
        from_user_id: BSUID,
        timestamp: "1700000000",
        type: "text",
        text: { body: "Hola" },
      },
    ]),
  );
  assert.equal(e.numero, "50252955555");
  assert.equal(e.bsuid, BSUID);
});

test("sin número y con un identificador que no es un BSUID: se ignora", () => {
  const m = (from_user_id: unknown) => ({
    id: "a",
    from_user_id,
    timestamp: "1700000000",
    type: "text",
    text: { body: "Hola" },
  });
  assert.deepEqual(leerEventos(conMensajes([m("x"), m(5), m("GT."), m("GT.1:escritura")])), []);
});

test("eco sin número: el chat es el BSUID del cliente", () => {
  const eco = { id: "e", from: "50252955555", to_user_id: BSUID, timestamp: "1700000000" };
  const value = { message_echoes: [{ ...eco, type: "text", text: { body: "Yo sigo" } }] };
  const eventos = leerEventos({ entry: [{ changes: [{ field: "smb_message_echoes", value }] }] });
  assert.deepEqual(eventos, [
    { tipo: "eco", id: "e", numero: BSUID, texto: "Yo sigo", ts: 1700000000000 },
  ]);
});
