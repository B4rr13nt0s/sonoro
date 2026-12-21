import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";

import { TOLERANCIA_FIRMA_S, leerEventos, verificarFirma, type CabecerasFirma } from "./webhook.ts";

// --- Firma (Standard Webhooks, v1 simétrica) ---

const SECRETO =
  "whsec_" + Buffer.from("una-llave-de-prueba-de-32-bytes!", "utf8").toString("base64");
const TS = 1_766_329_200; // segundos unix
const AHORA = TS * 1000;

/** `v1,` + base64(HMAC-SHA256(llave, `${id}.${ts}.${cuerpo}`)), con la llave decodificada de `whsec_`. */
function firmar(id: string, ts: number | string, cuerpo: string, secreto = SECRETO): string {
  const llave = Buffer.from(secreto.slice("whsec_".length), "base64");
  return (
    "v1," + createHmac("sha256", llave).update(`${id}.${ts}.${cuerpo}`, "utf8").digest("base64")
  );
}

function cabeceras(cuerpo: string, extra: Partial<CabecerasFirma> = {}): CabecerasFirma {
  return { id: "msg_1", timestamp: String(TS), firma: firmar("msg_1", TS, cuerpo), ...extra };
}

test("firma válida → true", () => {
  const cuerpo = '{"a":"ñ"}';
  assert.equal(verificarFirma(cuerpo, cabeceras(cuerpo), SECRETO, AHORA), true);
  // Los bytes crudos dan lo mismo que el texto.
  assert.equal(
    verificarFirma(new Uint8Array(Buffer.from(cuerpo, "utf8")), cabeceras(cuerpo), SECRETO, AHORA),
    true,
  );
});

test("vector del estándar → true", () => {
  // El ejemplo de Standard Webhooks / Svix; el algoritmo se contrastó con
  // github.com/standard-webhooks/standard-webhooks (spec/standard-webhooks.md).
  assert.equal(
    verificarFirma(
      '{"test": 2432232314}',
      {
        id: "msg_p5jXN8AQM9LWM0D4loKWxJek",
        timestamp: "1614265330",
        firma: "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
      },
      "whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw",
      1614265330 * 1000,
    ),
    true,
  );
});

test("varias firmas separadas por espacio: basta una → true", () => {
  const cuerpo = '{"a":1}';
  const buena = firmar("msg_1", TS, cuerpo);
  const firma = `v1,malo ${buena}`;
  assert.equal(verificarFirma(cuerpo, cabeceras(cuerpo, { firma }), SECRETO, AHORA), true);
});

test("firma que no cuadra, cabeceras que faltan, hora fuera de tolerancia o secreto inválido → false", () => {
  const cuerpo = '{"a":1}';
  const c = cabeceras(cuerpo);
  const casos: [string, () => boolean][] = [
    ["cuerpo alterado", () => verificarFirma('{"a":2}', c, SECRETO, AHORA)],
    [
      "secreto distinto",
      () => verificarFirma(cuerpo, c, "whsec_" + Buffer.from("otra").toString("base64"), AHORA),
    ],
    ["id distinto", () => verificarFirma(cuerpo, { ...c, id: "msg_2" }, SECRETO, AHORA)],
    ["sin id", () => verificarFirma(cuerpo, { ...c, id: null }, SECRETO, AHORA)],
    ["sin timestamp", () => verificarFirma(cuerpo, { ...c, timestamp: null }, SECRETO, AHORA)],
    ["sin firma", () => verificarFirma(cuerpo, { ...c, firma: null }, SECRETO, AHORA)],
    [
      "firma sin v1,",
      () => verificarFirma(cuerpo, { ...c, firma: c.firma!.slice(3) }, SECRETO, AHORA),
    ],
    [
      "firma con otra versión",
      () => verificarFirma(cuerpo, { ...c, firma: "v2" + c.firma!.slice(2) }, SECRETO, AHORA),
    ],
    [
      "301 s después",
      () => verificarFirma(cuerpo, c, SECRETO, AHORA + (TOLERANCIA_FIRMA_S + 1) * 1000),
    ],
    [
      "301 s antes",
      () => verificarFirma(cuerpo, c, SECRETO, AHORA - (TOLERANCIA_FIRMA_S + 1) * 1000),
    ],
    [
      "timestamp que no es número",
      () =>
        verificarFirma(
          cuerpo,
          { id: "msg_1", timestamp: "ayer", firma: firmar("msg_1", "ayer", cuerpo) },
          SECRETO,
          AHORA,
        ),
    ],
    [
      "timestamp vacío",
      () =>
        verificarFirma(
          cuerpo,
          { id: "msg_1", timestamp: "", firma: firmar("msg_1", "", cuerpo) },
          SECRETO,
          AHORA,
        ),
    ],
    ["secreto vacío", () => verificarFirma(cuerpo, c, "", AHORA)],
    ["secreto sin whsec_", () => verificarFirma(cuerpo, c, SECRETO.slice(6), AHORA)],
    ["secreto no texto", () => verificarFirma(cuerpo, c, undefined as unknown as string, AHORA)],
    ["firma vacía", () => verificarFirma(cuerpo, { ...c, firma: "" }, SECRETO, AHORA)],
    ["firma v1, vacía", () => verificarFirma(cuerpo, { ...c, firma: "v1," }, SECRETO, AHORA)],
  ];
  for (const [nombre, caso] of casos) assert.equal(caso(), false, nombre);
});

test("dentro de la tolerancia (300 s exactos) → true", () => {
  const cuerpo = '{"a":1}';
  const c = cabeceras(cuerpo);
  assert.equal(verificarFirma(cuerpo, c, SECRETO, AHORA + TOLERANCIA_FIRMA_S * 1000), true);
  assert.equal(verificarFirma(cuerpo, c, SECRETO, AHORA - TOLERANCIA_FIRMA_S * 1000), true);
});

test("hora actual no finita (NaN, Infinity) → false: la frescura no se puede comprobar", () => {
  const cuerpo = '{"a":1}';
  const c = cabeceras(cuerpo);
  for (const ahora of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(verificarFirma(cuerpo, c, SECRETO, ahora), false, String(ahora));
  }
});

// --- Lectura de eventos ---

const CUENTA = "acc1";
const SENT_AT = "2026-12-21T15:00:00Z";
const TS_MS = Date.parse(SENT_AT);

type Obj = Record<string, unknown>;

function recibido(mensaje: Obj = {}, extra: Obj = {}) {
  return {
    id: "evt_1",
    event: "message.received",
    timestamp: SENT_AT,
    message: {
      platform: "whatsapp",
      conversationId: "conv1",
      platformMessageId: "wamid.A",
      sentAt: SENT_AT,
      text: "hola",
      attachments: [],
      sender: { id: "50255551234", phoneNumber: "+50255551234" },
      ...mensaje,
    },
    account: { accountId: CUENTA },
    ...extra,
  };
}

function enviado(mensaje: Obj = {}, extra: Obj = {}) {
  return {
    id: "evt_2",
    event: "message.sent",
    timestamp: SENT_AT,
    message: {
      platform: "whatsapp",
      conversationId: "conv1",
      platformMessageId: "wamid.B",
      sentAt: SENT_AT,
      direction: "outgoing",
      text: "ya le escribo",
      attachments: [],
      source: "whatsapp_business_app",
      sentVia: null,
      ...mensaje,
    },
    conversation: { participantId: "50255551234" },
    account: { accountId: CUENTA },
    ...extra,
  };
}

test("texto", () => {
  assert.deepEqual(leerEventos(recibido(), CUENTA), [
    {
      tipo: "texto",
      id: "wamid.A",
      numero: "50255551234",
      conversacion: "conv1",
      texto: "hola",
      ts: TS_MS,
    },
  ]);
});

test("sin platformMessageId → id del evento", () => {
  const [e] = leerEventos(recibido({ platformMessageId: undefined }), CUENTA);
  assert.equal(e.id, "evt_1");
});

test("sin ningún id → []", () => {
  assert.deepEqual(
    leerEventos(recibido({ platformMessageId: undefined }, { id: undefined }), CUENTA),
    [],
  );
});

test("sentAt ilegible → ts = la hora actual", () => {
  const antes = Date.now();
  const [e] = leerEventos(recibido({ sentAt: "no es fecha" }), CUENTA);
  assert.ok(e.ts >= antes && e.ts <= Date.now());
});

test("sin conversationId → el evento sale sin conversacion", () => {
  const [e] = leerEventos(recibido({ conversationId: undefined }), CUENTA);
  assert.equal("conversacion" in e, false);
});

test("con teléfono y BSUID → numero = dígitos, bsuid aparte", () => {
  const [e] = leerEventos(
    recibido({
      sender: {
        id: "50255551234",
        phoneNumber: "+50255551234",
        businessScopedUserId: "US.13491208655302741918",
      },
    }),
    CUENTA,
  );
  assert.equal(e.numero, "50255551234");
  assert.equal(e.bsuid, "US.13491208655302741918");
});

test("solo BSUID → numero = BSUID, sin bsuid", () => {
  const [e] = leerEventos(
    recibido({
      sender: { id: "US.13491208655302741918", businessScopedUserId: "US.13491208655302741918" },
    }),
    CUENTA,
  );
  assert.equal(e.numero, "US.13491208655302741918");
  assert.equal("bsuid" in e, false);
});

test("sin teléfono ni BSUID válido → []", () => {
  for (const sender of [
    {},
    { id: "abc" },
    { id: "abc", businessScopedUserId: "GT.1:escritura" },
    { phoneNumber: "sin dígitos", businessScopedUserId: "x" },
    null,
  ]) {
    assert.deepEqual(leerEventos(recibido({ sender }), CUENTA), [], JSON.stringify(sender));
  }
});

test("adjuntos → no_texto con la clase del primero", () => {
  const casos: [string, string][] = [
    ["image", "imagen"],
    ["video", "video"],
    ["file", "documento"],
    ["sticker", "sticker"],
    ["audio", "audio"],
    ["share", "otro"],
    ["algo_nuevo", "otro"],
  ];
  for (const [type, clase] of casos) {
    const eventos = leerEventos(
      recibido({ text: null, attachments: [{ type }, { type: "audio" }] }),
      CUENTA,
    );
    assert.deepEqual(
      eventos,
      [
        {
          tipo: "no_texto",
          id: "wamid.A",
          numero: "50255551234",
          conversacion: "conv1",
          clase,
          ts: TS_MS,
        },
      ],
      type,
    );
  }
});

test("una imagen con pie de foto sigue siendo no_texto imagen", () => {
  const [e] = leerEventos(recibido({ text: "pie", attachments: [{ type: "image" }] }), CUENTA);
  assert.equal(e.tipo, "no_texto");
  assert.equal(e.tipo === "no_texto" && e.clase, "imagen");
});

test("sin texto ni adjuntos → no_texto clase otro", () => {
  for (const mensaje of [
    { text: null },
    { text: "" },
    { text: undefined, attachments: undefined },
  ]) {
    const [e] = leerEventos(recibido(mensaje), CUENTA);
    assert.equal(e.tipo, "no_texto");
    assert.equal(e.tipo === "no_texto" && e.clase, "otro");
  }
});

test("metadata.standby → []", () => {
  assert.deepEqual(leerEventos(recibido({ metadata: { standby: true } }), CUENTA), []);
  assert.deepEqual(leerEventos(recibido({}, { metadata: { standby: true } }), CUENTA), []);
  assert.equal(leerEventos(recibido({ metadata: { standby: false } }), CUENTA).length, 1);
});

test("otra cuenta, otra plataforma u otro evento → []", () => {
  assert.deepEqual(leerEventos(recibido({}, { account: { accountId: "acc2" } }), CUENTA), []);
  assert.deepEqual(leerEventos(recibido({}, { account: undefined }), CUENTA), []);
  assert.deepEqual(leerEventos(recibido({ platform: "instagram" }), CUENTA), []);
  assert.deepEqual(leerEventos(recibido({}, { event: "message.read" }), CUENTA), []);
  assert.deepEqual(leerEventos(enviado({}, { account: { accountId: "acc2" } }), CUENTA), []);
  // Sin cuenta configurada no entra nada (nunca debería pasar: config.ts la exige).
  assert.deepEqual(leerEventos(recibido(), ""), []);
});

test("payload raro → [] sin lanzar", () => {
  for (const payload of [
    null,
    undefined,
    "x",
    42,
    [],
    {},
    { event: "message.received" },
    recibido({}, { message: undefined }),
    recibido({}, { message: "x" }),
    recibido({ attachments: "x" }),
    recibido({ attachments: [null] }),
  ]) {
    assert.doesNotThrow(() => leerEventos(payload, CUENTA));
  }
  assert.deepEqual(leerEventos(null, CUENTA), []);
  assert.deepEqual(leerEventos(recibido({}, { message: undefined }), CUENTA), []);
  // Un adjunto ilegible no deja de ser un adjunto.
  const [e] = leerEventos(recibido({ attachments: [null] }), CUENTA);
  assert.equal(e.tipo === "no_texto" && e.clase, "otro");
});

test("eco de la app", () => {
  assert.deepEqual(leerEventos(enviado(), CUENTA), [
    {
      tipo: "eco",
      id: "wamid.B",
      numero: "50255551234",
      conversacion: "conv1",
      texto: "ya le escribo",
      ts: TS_MS,
    },
  ]);
});

test("eco con participantId «+50255551234» → numero 50255551234 (el mismo chat del cliente)", () => {
  const [e] = leerEventos(enviado({}, { conversation: { participantId: "+50255551234" } }), CUENTA);
  assert.equal(e.numero, "50255551234");
  const [r] = leerEventos(recibido(), CUENTA);
  assert.equal(e.numero, r.numero);
});

test("eco con participantId BSUID → numero = BSUID", () => {
  const [e] = leerEventos(
    enviado({}, { conversation: { participantId: "US.13491208655302741918" } }),
    CUENTA,
  );
  assert.equal(e.numero, "US.13491208655302741918");
  assert.equal("bsuid" in e, false);
});

test("eco sin participantId legible → []", () => {
  for (const conversation of [undefined, {}, { participantId: "abc" }, { participantId: 5 }]) {
    assert.deepEqual(leerEventos(enviado({}, { conversation }), CUENTA), []);
  }
});

test("eco sin texto, o con metadata.unsupported → texto null", () => {
  for (const mensaje of [
    { text: null, attachments: [{ type: "image" }] },
    { text: "" },
    { metadata: { unsupported: { code: 131051 } } },
  ]) {
    const [e] = leerEventos(enviado(mensaje), CUENTA);
    assert.equal(e.tipo, "eco");
    assert.equal(e.tipo === "eco" && e.texto, null, JSON.stringify(mensaje));
  }
});

test("sentVia api → [] (la respuesta del bot), también con source cloud_api", (t) => {
  const avisos = t.mock.method(console, "warn", () => {});
  assert.deepEqual(leerEventos(enviado({ sentVia: "api" }), CUENTA), []);
  assert.deepEqual(leerEventos(enviado({ sentVia: "api", source: "cloud_api" }), CUENTA), []);
  // Es lo esperado: no deja línea en el log.
  assert.equal(avisos.mock.callCount(), 0);
});

test("sentVia human con source cloud_api → eco (Byron desde el panel de Zernio)", () => {
  const [e] = leerEventos(enviado({ sentVia: "human", source: "cloud_api" }), CUENTA);
  assert.equal(e.tipo, "eco");
  assert.equal(e.numero, "50255551234");
});

test("meta_business_agent, broadcast o workflow → [] y una línea en el log sin texto ni número", (t) => {
  const avisos: string[] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => {
    avisos.push(args.map(String).join(" "));
  });
  for (const mensaje of [
    { source: "meta_business_agent", sentVia: null },
    { source: "cloud_api", sentVia: "broadcast" },
    { source: "cloud_api", sentVia: "workflow" },
  ]) {
    assert.deepEqual(leerEventos(enviado(mensaje), CUENTA), []);
  }
  assert.equal(avisos.length, 3);
  for (const a of avisos) {
    assert.match(a, /^\[bot\] envío ajeno al bot en el número: source=\S+ sentVia=\S+$/);
    assert.doesNotMatch(a, /5555|ya le escribo/);
  }
});
