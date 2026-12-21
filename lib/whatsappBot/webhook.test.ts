import test, { type TestContext } from "node:test";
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

/**
 * Un evento v2 (`payloadVersion: 2`, el de `POST /v2/webhooks`), según
 * `MessageReceivedWebhook` de zernio.com/openapi-v2.json: el mensaje va en
 * `data.object` y la conversación al lado.
 */
function recibido(objeto: Obj = {}, data: Obj = {}, extra: Obj = {}) {
  return {
    id: "evt_1",
    type: "message.received",
    apiVersion: 2,
    createdAt: "2026-12-21T15:00:03Z",
    data: {
      zernioMessageId: "64e1f0a9e2b5af0012ab34cd",
      conversation: {
        id: "conv1",
        platformConversationId: "50255551234",
        participantId: "50255551234",
        contactId: null,
      },
      attribution: {},
      object: {
        id: "wamid.A",
        conversationId: "conv1",
        accountId: CUENTA,
        platform: "whatsapp",
        direction: "incoming",
        message: "hola",
        senderId: "50255551234",
        senderPhoneNumber: "+50255551234",
        attachments: [],
        sentVia: null,
        sentAt: SENT_AT,
        ...objeto,
      },
      ...data,
    },
    ...extra,
  };
}

function enviado(objeto: Obj = {}, data: Obj = {}, extra: Obj = {}) {
  return recibido(
    {
      id: "wamid.B",
      direction: "outgoing",
      message: "ya le escribo",
      senderId: "50252955555",
      senderPhoneNumber: undefined,
      ...objeto,
    },
    data,
    { id: "evt_2", type: "message.sent", ...extra },
  );
}

/** Lo que se escribe en el log con console.warn, línea por línea. */
function capturarAvisos(t: TestContext): string[] {
  const avisos: string[] = [];
  t.mock.method(console, "warn", (...args: unknown[]) => {
    avisos.push(args.map(String).join(" "));
  });
  return avisos;
}

const conParticipante = (participantId: unknown) => ({
  conversation: { id: "conv1", participantId },
});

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

test("sin id del mensaje → id del evento; sin ninguno → []", () => {
  const [e] = leerEventos(recibido({ id: undefined }), CUENTA);
  assert.equal(e.id, "evt_1");
  assert.deepEqual(leerEventos(recibido({ id: undefined }, {}, { id: undefined }), CUENTA), []);
});

test("sin sentAt → createdAt del mensaje, luego el del evento, luego la hora actual", () => {
  const ts = (objeto: Obj, extra: Obj = {}) =>
    leerEventos(recibido(objeto, {}, extra), CUENTA)[0].ts;
  assert.equal(ts({ sentAt: undefined, createdAt: "2026-12-21T15:00:01Z" }), TS_MS + 1000);
  assert.equal(ts({ sentAt: undefined }), TS_MS + 3000);
  const antes = Date.now();
  const t = ts({ sentAt: "no es fecha" }, { createdAt: undefined });
  assert.ok(t >= antes && t <= Date.now());
});

test("la conversación sale del mensaje o de data.conversation; sin ninguna, no va", () => {
  const [a] = leerEventos(recibido({ conversationId: undefined }), CUENTA);
  assert.equal(a.conversacion, "conv1");
  const [b] = leerEventos(
    recibido({ conversationId: undefined }, { conversation: undefined }),
    CUENTA,
  );
  assert.equal("conversacion" in b, false);
});

test("con teléfono y BSUID → numero = dígitos, bsuid aparte", () => {
  const bsuid = "US.13491208655302741918";
  for (const e of [
    ...leerEventos(recibido({ senderId: bsuid }), CUENTA),
    ...leerEventos(recibido({}, conParticipante(bsuid)), CUENTA),
  ]) {
    assert.equal(e.numero, "50255551234");
    assert.equal(e.bsuid, bsuid);
  }
});

test("sin senderPhoneNumber → el teléfono de participantId o de senderId", () => {
  const [a] = leerEventos(recibido({ senderPhoneNumber: undefined, senderId: "x" }), CUENTA);
  assert.equal(a.numero, "50255551234");
  const [b] = leerEventos(
    recibido({ senderPhoneNumber: undefined }, conParticipante(null)),
    CUENTA,
  );
  assert.equal(b.numero, "50255551234");
});

test("solo BSUID → numero = BSUID, sin bsuid", () => {
  const bsuid = "US.13491208655302741918";
  const [e] = leerEventos(
    recibido({ senderId: bsuid, senderPhoneNumber: undefined }, conParticipante(bsuid)),
    CUENTA,
  );
  assert.equal(e.numero, bsuid);
  assert.equal("bsuid" in e, false);
});

test("sin teléfono ni BSUID válido → [] y una línea en el log sin datos del cliente", (t) => {
  const avisos = capturarAvisos(t);
  for (const id of [undefined, null, 5, "abc", "GT.1:escritura", "1234567"]) {
    const evento = recibido({ senderId: id, senderPhoneNumber: undefined }, conParticipante(id));
    assert.deepEqual(leerEventos(evento, CUENTA), [], String(id));
  }
  assert.equal(avisos.length, 6);
  for (const a of avisos) assert.equal(a, "[bot] message.received de Zernio ilegible: sin cliente");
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
    const [e] = leerEventos(
      recibido({ message: null, attachments: [{ type }, { type: "audio" }] }),
      CUENTA,
    );
    assert.equal(e.tipo === "no_texto" && e.clase, clase, type);
  }
});

test("una imagen con pie de foto sigue siendo no_texto imagen", () => {
  const [e] = leerEventos(recibido({ message: "pie", attachments: [{ type: "image" }] }), CUENTA);
  assert.equal(e.tipo === "no_texto" && e.clase, "imagen");
});

test("sin texto ni adjuntos → no_texto clase otro", () => {
  for (const objeto of [
    { message: null },
    { message: "" },
    { message: undefined, attachments: undefined },
  ]) {
    const [e] = leerEventos(recibido(objeto), CUENTA);
    assert.equal(e.tipo === "no_texto" && e.clase, "otro");
  }
});

test("texto que Zernio no mandó por la retención cero → no_texto, con aviso en el log", (t) => {
  const avisos = capturarAvisos(t);
  const [e] = leerEventos(recibido({ message: null, contentNotRetained: true }), CUENTA);
  assert.equal(e.tipo, "no_texto");
  assert.equal(avisos.length, 1);
  assert.doesNotMatch(avisos[0], /5555/);
});

test("dataTruncated (mensaje enorme, solo ids) → no_texto recibido o eco sin texto", () => {
  const objeto = { id: "wamid.T", type: "message", conversationId: "conv1", accountId: CUENTA };
  const data = { conversation: { id: "conv1", participantId: "50255551234" }, object: objeto };
  const [r] = leerEventos(recibido({}, data, { dataTruncated: true }), CUENTA);
  assert.equal(r.tipo === "no_texto" && r.clase, "otro");
  assert.equal(r.numero, "50255551234");
  const [e] = leerEventos(enviado({}, data, { dataTruncated: true }), CUENTA);
  assert.equal(e.tipo === "eco" && e.texto, null);
});

test("metadata.standby → []", () => {
  assert.deepEqual(leerEventos(recibido({}, { metadata: { standby: true } }), CUENTA), []);
  assert.deepEqual(leerEventos(recibido({ metadata: { standby: true } }), CUENTA), []);
  assert.equal(leerEventos(recibido({}, { metadata: { standby: false } }), CUENTA).length, 1);
});

test("otra cuenta, otra plataforma, otro evento o una muestra de prueba → []", () => {
  assert.deepEqual(leerEventos(recibido({ accountId: "acc2" }), CUENTA), []);
  assert.deepEqual(leerEventos(recibido({ accountId: undefined }), CUENTA), []);
  assert.deepEqual(leerEventos(recibido({ platform: "instagram" }), CUENTA), []);
  assert.deepEqual(leerEventos(recibido({}, {}, { type: "message.read" }), CUENTA), []);
  assert.deepEqual(leerEventos(recibido({}, {}, { test: true }), CUENTA), []);
  assert.deepEqual(leerEventos(enviado({ accountId: "acc2" }), CUENTA), []);
  // Sin cuenta configurada no entra nada (nunca debería pasar: config.ts la exige).
  assert.deepEqual(leerEventos(recibido({ accountId: "" }), ""), []);
});

test("un evento con formato v1 → [] y un aviso: así se perdieron los primeros mensajes", (t) => {
  const avisos = capturarAvisos(t);
  const v1 = {
    id: "evt_1",
    event: "message.received",
    message: { platform: "whatsapp", text: "hola", sender: { id: "50255551234" } },
    account: { accountId: CUENTA },
  };
  assert.deepEqual(leerEventos(v1, CUENTA), []);
  assert.deepEqual(avisos, ["[bot] evento de Zernio sin el formato v2 (falta type)"]);
});

test("payload raro → [] sin lanzar", (t) => {
  capturarAvisos(t);
  for (const payload of [
    null,
    undefined,
    "x",
    42,
    [],
    {},
    { type: "message.received" },
    { type: "message.received", data: "x" },
    recibido({}, { object: undefined }),
    recibido({}, { object: "x" }),
  ]) {
    assert.deepEqual(leerEventos(payload, CUENTA), []);
  }
  assert.doesNotThrow(() => leerEventos(recibido({ attachments: "x" }), CUENTA));
  // Un adjunto ilegible no deja de ser un adjunto.
  const [e] = leerEventos(recibido({ attachments: [null] }), CUENTA);
  assert.equal(e.tipo === "no_texto" && e.clase, "otro");
});

test("eco de la app (sentVia null) → mismo chat que el cliente", () => {
  const ecos = leerEventos(enviado(), CUENTA);
  assert.deepEqual(ecos, [
    {
      tipo: "eco",
      id: "wamid.B",
      numero: "50255551234",
      conversacion: "conv1",
      texto: "ya le escribo",
      ts: TS_MS,
    },
  ]);
  assert.equal(ecos[0].numero, leerEventos(recibido(), CUENTA)[0].numero);
  const [conMas] = leerEventos(enviado({}, conParticipante("+50255551234")), CUENTA);
  assert.equal(conMas.numero, "50255551234");
});

test("eco: el cliente es participantId, nunca senderId (el número de Sonoro)", (t) => {
  capturarAvisos(t);
  const [e] = leerEventos(enviado({}, conParticipante("US.13491208655302741918")), CUENTA);
  assert.equal(e.numero, "US.13491208655302741918");
  assert.equal("bsuid" in e, false);
  for (const id of [undefined, null, "abc", 5]) {
    assert.deepEqual(leerEventos(enviado({}, conParticipante(id)), CUENTA), []);
  }
});

test("eco sin texto, o con metadata.unsupported → texto null", () => {
  for (const evento of [
    enviado({ message: null, attachments: [{ type: "image" }] }),
    enviado({ message: "" }),
    enviado({}, { metadata: { unsupported: { code: 131051 } } }),
  ]) {
    const [e] = leerEventos(evento, CUENTA);
    assert.equal(e.tipo === "eco" && e.texto, null);
  }
});

test("sentVia api → [] sin línea en el log (la respuesta del bot)", (t) => {
  const avisos = capturarAvisos(t);
  assert.deepEqual(leerEventos(enviado({ sentVia: "api" }), CUENTA), []);
  assert.equal(avisos.length, 0);
});

test("sentVia human → eco (Byron desde el panel de Zernio)", () => {
  const [e] = leerEventos(enviado({ sentVia: "human" }), CUENTA);
  assert.equal(e.tipo, "eco");
});

test("broadcast, workflow u otro envío automático → [] y una línea en el log sin texto ni número", (t) => {
  const avisos = capturarAvisos(t);
  for (const sentVia of ["broadcast", "sequence", "workflow", "bulk-api"]) {
    assert.deepEqual(leerEventos(enviado({ sentVia }), CUENTA), []);
  }
  assert.equal(avisos.length, 4);
  for (const a of avisos) {
    assert.match(a, /^\[bot\] envío ajeno al bot en el número: sentVia=\S+$/);
  }
});
