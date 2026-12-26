import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";

import type { ClienteClaude } from "./agente.ts";
import { crearAlmacenMemoria, crearDatosMemoria } from "./almacen-memoria.ts";
import type { Almacen } from "./almacen.ts";
import type { EntornoBot } from "./config.ts";
import { CANDADO_MS, type Dependencias } from "./procesar.ts";
import {
  DURACION_MAXIMA_S,
  PLAZO_LLAMADA_MS,
  clienteConPlazo,
  manejarPost,
  plazoLlamada,
  venceClaude,
} from "./ruta.ts";
import type { CabecerasFirma, EventoWhatsApp } from "./webhook.ts";

const SECRETO = "whsec_" + Buffer.from("secreto-de-prueba", "utf8").toString("base64");
const OTRO_SECRETO = "whsec_" + Buffer.from("otro-secreto", "utf8").toString("base64");

const ENTORNO: EntornoBot = {
  habilitado: true,
  apiKey: "token",
  accountId: "acc1",
  webhookSecret: SECRETO,
  numerosPrueba: null,
};

const INICIO = 1_700_000_000_000;

const bytes = (s: string) => new Uint8Array(Buffer.from(s, "utf8"));

/**
 * Las tres cabeceras de Standard Webhooks. La hora de la firma sigue al reloj
 * de las pruebas (INICIO): `d.reloj` da la hora tanto al plazo de Claude como
 * a la frescura de la firma.
 */
function firmar(
  cuerpo: string,
  secreto = SECRETO,
  ts: number = INICIO / 1000,
  id = "msg_1",
): CabecerasFirma {
  const llave = Buffer.from(secreto.slice("whsec_".length), "base64");
  const firma =
    "v1," + createHmac("sha256", llave).update(`${id}.${ts}.${cuerpo}`, "utf8").digest("base64");
  return { id, timestamp: String(ts), firma };
}

/** Un `message.received` de Zernio (un evento por POST); `cuenta` es la que lo manda. */
function cuerpoCon(id: string, cuenta = "acc1"): string {
  const sentAt = new Date(INICIO).toISOString();
  return JSON.stringify({
    id: `evt_${id}`,
    type: "message.received",
    apiVersion: 2,
    createdAt: sentAt,
    data: {
      conversation: { id: "conv1", participantId: "50252955555" },
      object: {
        id,
        conversationId: "conv1",
        accountId: cuenta,
        platform: "whatsapp",
        direction: "incoming",
        message: "Hola ñandú 0",
        senderId: "50252955555",
        senderPhoneNumber: "+50252955555",
        attachments: [],
        sentVia: null,
        sentAt,
      },
    },
  });
}

/** Un entorno de prueba: guarda lo programado y cuenta almacenes y eventos. */
function preparar(
  opciones: {
    entorno?: EntornoBot | null;
    procesar?: (e: EventoWhatsApp, d: Dependencias) => Promise<void>;
    reloj?: () => number;
  } = {},
) {
  const programado: (() => Promise<void>)[] = [];
  const almacenes: Almacen[] = [];
  const procesados: { id: string; almacen: Almacen }[] = [];
  const datos = crearDatosMemoria();
  const deps = {
    entorno: opciones.entorno === undefined ? ENTORNO : opciones.entorno,
    inicio: INICIO,
    reloj: opciones.reloj ?? (() => INICIO),
    programar: (trabajo: () => Promise<void>) => {
      programado.push(trabajo);
    },
    crearDeps: (entorno: EntornoBot): Dependencias => {
      const almacen = crearAlmacenMemoria(new Map(), datos);
      almacenes.push(almacen);
      return {
        almacen,
        entorno,
        enviar: async () => null,
        turno: async () => ({ tipo: "texto", texto: "", precios: { productos: [], otros: [] } }),
        esperar: async () => {},
        ahora: () => new Date(),
      };
    },
    procesar:
      opciones.procesar ??
      (async (e: EventoWhatsApp, d: Dependencias) => {
        procesados.push({ id: e.id, almacen: d.almacen });
      }),
  };
  const correr = async () => {
    for (const t of programado) await t();
  };
  return { deps, programado, almacenes, procesados, correr };
}

// --- POST ---

test("POST: firma inválida → 401 y no se procesa nada", async () => {
  const p = preparar();
  const cuerpo = cuerpoCon("a");
  for (const cabeceras of [
    { id: null, timestamp: null, firma: null },
    { id: "msg_1", timestamp: String(INICIO / 1000), firma: "v1," + "AAAA".repeat(10) },
    firmar(cuerpo, OTRO_SECRETO),
  ]) {
    const r = await manejarPost(bytes(cuerpo), cabeceras, p.deps);
    assert.equal(r.status, 401);
  }
  await p.correr();
  assert.equal(p.programado.length, 0);
  assert.equal(p.almacenes.length, 0);
});

test("POST: firma vieja (reloj 301 s después) → 401 y nada programado", async () => {
  const cuerpo = cuerpoCon("a");
  const p = preparar({ reloj: () => INICIO + 301_000 });
  const r = await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
  assert.equal(r.status, 401);
  await p.correr();
  assert.equal(p.programado.length, 0);
  assert.equal(p.procesados.length, 0);
});

test("POST: la hora de la firma sale de d.reloj", async () => {
  const cuerpo = cuerpoCon("a");
  // Firma fechada 301 s DESPUÉS de INICIO: con el reloj en INICIO está fuera de tolerancia…
  const futura = firmar(cuerpo, SECRETO, INICIO / 1000 + 301);
  const p1 = preparar();
  assert.equal((await manejarPost(bytes(cuerpo), futura, p1.deps)).status, 401);
  // …y con el reloj 100 s después ya cae dentro de los 300 s.
  const p2 = preparar({ reloj: () => INICIO + 100_000 });
  assert.equal((await manejarPost(bytes(cuerpo), futura, p2.deps)).status, 200);
  assert.equal(p2.programado.length, 1);
});

test("POST: sin entorno o con el bot apagado → 200 y no se procesa nada", async () => {
  const cuerpo = cuerpoCon("a");
  for (const entorno of [null, { ...ENTORNO, habilitado: false }]) {
    const p = preparar({ entorno });
    const r = await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
    assert.equal(r.status, 200);
    await p.correr();
    assert.equal(p.programado.length, 0);
    assert.equal(p.procesados.length, 0);
  }
});

test("POST: firma válida → 200 antes de procesar; después, con su propio almacén", async () => {
  const p = preparar();
  const cuerpo = cuerpoCon("a");
  const r = await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
  assert.equal(r.status, 200);
  // Nada corrió todavía: el trabajo quedó programado para después de la respuesta.
  assert.equal(p.procesados.length, 0);
  assert.equal(p.programado.length, 1);

  await p.correr();
  assert.deepEqual(
    p.procesados.map((x) => x.id),
    ["a"],
  );
  assert.equal(p.almacenes.length, 1);
  assert.equal(p.procesados[0].almacen, p.almacenes[0]);
});

test("POST: varios POST → un almacén por evento, procesados en el orden en que se programaron", async () => {
  let activos = 0;
  let maximo = 0;
  const orden: string[] = [];
  const p = preparar({
    procesar: async (e) => {
      activos += 1;
      maximo = Math.max(maximo, activos);
      await new Promise((r) => setTimeout(r, 5));
      orden.push(e.id);
      activos -= 1;
    },
  });
  for (const id of ["a", "b", "c"]) {
    const cuerpo = cuerpoCon(id);
    await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
  }
  await p.correr();
  assert.equal(maximo, 1);
  assert.deepEqual(orden, ["a", "b", "c"]);
  assert.equal(p.almacenes.length, 3);
  assert.equal(new Set(p.almacenes).size, 3);
});

test("POST: un evento que lanza se registra sin texto ni número", async (t) => {
  const errores: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    errores.push(args.map(String).join(" "));
  });
  const p = preparar({
    procesar: async () => {
      throw new Error("Redis cayó con wa:chat:50252955555 y «Hola ñandú 0»");
    },
  });
  const cuerpo = cuerpoCon("a");
  const r = await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
  assert.equal(r.status, 200);
  await p.correr();
  assert.equal(errores.length, 1);
  assert.doesNotMatch(errores[0], /50252955555/);
  assert.doesNotMatch(errores[0], /ñandú/);
  assert.match(errores[0], /5555/);
});

test("POST: si crear las dependencias lanza (falta Upstash), se registra y no se propaga", async (t) => {
  const errores: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    errores.push(args.map(String).join(" "));
  });
  const p = preparar();
  const deps = {
    ...p.deps,
    crearDeps: (): Dependencias => {
      throw new Error("Falta la conexión a Upstash Redis");
    },
  };
  const cuerpo = cuerpoCon("a");
  const r = await manejarPost(bytes(cuerpo), firmar(cuerpo), deps);
  assert.equal(r.status, 200);
  await p.correr();
  assert.equal(errores.length, 1);
});

test("POST: firma válida pero JSON roto o evento que no es de mensaje → 200 y nada programado", async () => {
  for (const cuerpo of [
    "{no es json",
    JSON.stringify({ type: "webhook.test", apiVersion: 2, data: { object: { id: "w1" } } }),
  ]) {
    const p = preparar();
    const r = await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
    assert.equal(r.status, 200);
    assert.equal(p.programado.length, 0);
  }
});

test("POST: evento de otra cuenta → 200 y nada programado", async () => {
  const p = preparar();
  const cuerpo = cuerpoCon("a", "otra-cuenta");
  const r = await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
  assert.equal(r.status, 200);
  await p.correr();
  assert.equal(p.programado.length, 0);
  assert.equal(p.procesados.length, 0);
});

test("POST: la firma se verifica sobre los bytes tal como llegaron", async () => {
  const p = preparar();
  const cuerpo = cuerpoCon("a");
  // Mismo JSON con otro espaciado: firma del original, cuerpo distinto → 401.
  const reformateado = JSON.stringify(JSON.parse(cuerpo), null, 2);
  const r = await manejarPost(bytes(reformateado), firmar(cuerpo), p.deps);
  assert.equal(r.status, 401);
});

// --- Tiempo ---

test("maxDuration de la ruta = DURACION_MAXIMA_S, y el candado no vence antes", () => {
  const ruta = readFileSync(
    new URL("../../app/api/whatsapp/webhook/route.ts", import.meta.url),
    "utf8",
  );
  const m = ruta.match(/export const maxDuration = (\d+);/);
  assert.ok(m, "route.ts declara maxDuration con un número literal");
  assert.equal(Number(m[1]), DURACION_MAXIMA_S);
  assert.ok(CANDADO_MS >= DURACION_MAXIMA_S * 1000);
  assert.doesNotMatch(ruta, /force-static/);
});

test("plazoLlamada: tope por llamada, reintento solo si caben tres plazos, nada si no queda tiempo", () => {
  assert.deepEqual(plazoLlamada(200_000), { timeout: PLAZO_LLAMADA_MS, maxRetries: 1 });
  assert.deepEqual(plazoLlamada(3 * PLAZO_LLAMADA_MS), {
    timeout: PLAZO_LLAMADA_MS,
    maxRetries: 1,
  });
  assert.deepEqual(plazoLlamada(3 * PLAZO_LLAMADA_MS - 1), {
    timeout: PLAZO_LLAMADA_MS,
    maxRetries: 0,
  });
  assert.deepEqual(plazoLlamada(20_000), { timeout: 20_000, maxRetries: 0 });
  assert.equal(plazoLlamada(4_999), null);
  assert.equal(plazoLlamada(-1), null);
});

test("clienteConPlazo: pasa el plazo restante a cada llamada y falla sin llamar si se agotó", async () => {
  const llamadas: { params: unknown; opciones: unknown }[] = [];
  const real = {
    beta: {
      messages: {
        async create(params: unknown, opciones: unknown) {
          llamadas.push({ params, opciones });
          return { id: "msg" };
        },
      },
    },
  } as unknown as ClienteClaude;
  let ahora = 1_000_000;
  const cliente = clienteConPlazo(real, ahora + 100_000, () => ahora);

  const r = await cliente.beta.messages.create({ model: "m" } as never);
  assert.deepEqual(r, { id: "msg" });
  assert.deepEqual(llamadas[0], {
    params: { model: "m" },
    opciones: { timeout: PLAZO_LLAMADA_MS, maxRetries: 0 },
  });

  ahora += 70_000; // quedan 30 s
  await cliente.beta.messages.create({ model: "m" } as never);
  assert.deepEqual(llamadas[1].opciones, { timeout: 30_000, maxRetries: 0 });

  // Quien pide menos, como la revisión de sentido, conserva su plazo; quien pide más, no.
  await cliente.beta.messages.create({ model: "m" } as never, { timeout: 8_000, maxRetries: 0 });
  assert.deepEqual(llamadas[2].opciones, { timeout: 8_000, maxRetries: 0 });
  await cliente.beta.messages.create({ model: "m" } as never, { timeout: 90_000 });
  assert.deepEqual(llamadas[3].opciones, { timeout: 30_000, maxRetries: 0 });

  ahora += 28_000; // quedan 2 s
  await assert.rejects(cliente.beta.messages.create({ model: "m" } as never), {
    name: "plazo_agotado",
  });
  assert.equal(llamadas.length, 4);
});

test("POST: pasado el plazo de Claude no se empieza el evento; el log dice solo cuántos", async (t) => {
  const errores: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    errores.push(args.map(String).join(" "));
  });
  // La firma se verifica con el reloj de la invocación; el plazo se agota después.
  let ahora = INICIO;
  const p = preparar({ reloj: () => ahora });
  const cuerpo = cuerpoCon("a");
  const r = await manejarPost(bytes(cuerpo), firmar(cuerpo, SECRETO, venceClaude(INICIO) / 1000), {
    ...p.deps,
    reloj: () => ahora,
  });
  assert.equal(r.status, 200);
  ahora = venceClaude(INICIO);
  await p.correr();
  assert.equal(p.procesados.length, 0);
  assert.equal(errores.length, 1);
  assert.match(errores[0], /\b1\b/);
  assert.doesNotMatch(errores[0], /50252955555|ñandú|5555/);
});

test("POST: antes del plazo se procesa el evento", async () => {
  const p = preparar();
  const cuerpo = cuerpoCon("a");
  await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
  await p.correr();
  assert.deepEqual(
    p.procesados.map((x) => x.id),
    ["a"],
  );
});

// --- Punta a punta ---

test("un mensaje firmado de Zernio llega al envío con su conversación", async () => {
  // La hora real: el almacén recorta el historial contra Date.now() (30 días).
  const T = Math.floor(Date.now() / 1000) * 1000;
  const iso = new Date(T).toISOString();
  const NUMERO = "50255551234";
  const programado: (() => Promise<void>)[] = [];
  const destinos: { numero: string; conversacion?: string; texto: string }[] = [];
  const datos = crearDatosMemoria();
  const candados = new Map();
  const almacenPrueba = () => crearAlmacenMemoria(candados, datos, () => T);
  const deps = {
    entorno: ENTORNO,
    inicio: T,
    reloj: () => T,
    programar: (trabajo: () => Promise<void>) => {
      programado.push(trabajo);
    },
    crearDeps: (entorno: EntornoBot): Dependencias => ({
      almacen: almacenPrueba(),
      entorno,
      enviar: async (destino, texto) => {
        destinos.push({ ...destino, texto });
        return "wamid.bot1";
      },
      turno: async () => ({
        tipo: "texto",
        texto: "Con gusto le ayudo.",
        precios: { productos: [], otros: [] },
      }),
      esperar: async () => {},
      ahora: () => new Date(T),
    }),
  };
  const correr = async () => {
    while (programado.length) await programado.shift()!();
  };
  const post = async (cuerpo: string, id: string) => {
    const r = await manejarPost(bytes(cuerpo), firmar(cuerpo, SECRETO, T / 1000, id), deps);
    assert.equal(r.status, 200);
    await correr();
  };

  // 1. El cliente escribe: el bot responde por la conversación de Zernio.
  await post(
    JSON.stringify({
      id: "evt_1",
      type: "message.received",
      apiVersion: 2,
      createdAt: iso,
      data: {
        conversation: { id: "conv1", participantId: NUMERO },
        object: {
          id: "wamid.cliente1",
          conversationId: "conv1",
          accountId: "acc1",
          platform: "whatsapp",
          direction: "incoming",
          message: "Hola, busco bocinas",
          senderId: NUMERO,
          senderPhoneNumber: "+" + NUMERO,
          attachments: [],
          sentVia: null,
          sentAt: iso,
        },
      },
    }),
    "msg_1",
  );
  assert.deepEqual(destinos, [
    { numero: NUMERO, conversacion: "conv1", texto: "Con gusto le ayudo." },
  ]);
  assert.equal((await almacenPrueba().leerChat(NUMERO))?.dueno, "bot");

  // 2. El eco de ese envío (sentVia "api") se descarta: el chat sigue con el bot.
  const eco = (mensaje: Record<string, unknown>, evt: string) =>
    JSON.stringify({
      id: evt,
      type: "message.sent",
      apiVersion: 2,
      createdAt: iso,
      data: {
        conversation: { id: "conv1", participantId: NUMERO },
        object: {
          id: "wamid.bot1",
          conversationId: "conv1",
          accountId: "acc1",
          platform: "whatsapp",
          direction: "outgoing",
          message: "Con gusto le ayudo.",
          senderId: "50200000000",
          attachments: [],
          sentVia: "api",
          sentAt: iso,
          ...mensaje,
        },
      },
    });
  // Otro id y otro texto: ni el id visto ni la huella del envío lo descartan, y
  // de no ser por sentVia "api" le pasaría el chat a Byron.
  const antes = (await almacenPrueba().leerHistorial(NUMERO)).length;
  await post(
    eco(
      {
        id: "wamid.otroEco",
        message: "Texto distinto del enviado",
      },
      "evt_2",
    ),
    "msg_2",
  );
  assert.equal((await almacenPrueba().leerChat(NUMERO))?.dueno, "bot");
  assert.equal((await almacenPrueba().leerHistorial(NUMERO)).length, antes);

  // 3. Byron escribe desde la app: el eco cae en el mismo chat y lo toma.
  await post(
    eco(
      {
        id: "wamid.byron1",
        message: "Yo le atiendo",
        sentVia: null,
      },
      "evt_3",
    ),
    "msg_3",
  );
  assert.equal((await almacenPrueba().leerChat(NUMERO))?.dueno, "byron");
  assert.equal(destinos.length, 1);
});
