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
  respuestaVerificacion,
  venceClaude,
} from "./ruta.ts";
import type { CabecerasFirma, EventoWhatsApp } from "./webhook.ts";

const SECRETO = "secreto-de-la-app";

const ENTORNO: EntornoBot = {
  habilitado: true,
  apiKey: "token",
  accountId: "123",
  webhookSecret: SECRETO,
  numerosPrueba: null,
};

const INICIO = 1_700_000_000_000;

const bytes = (s: string) => new Uint8Array(Buffer.from(s, "utf8"));

// Task 5: firma y cuerpos todavía de Meta; esa tarea los pasa a Zernio.
function firmar(cuerpo: string, secreto = SECRETO): CabecerasFirma {
  const firma = "sha256=" + createHmac("sha256", secreto).update(cuerpo, "utf8").digest("hex");
  return { id: null, timestamp: null, firma };
}

function cuerpoCon(ids: string[]): string {
  return JSON.stringify({
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              messages: ids.map((id, i) => ({
                from: "50252955555",
                id,
                timestamp: String(1700000000 + i),
                type: "text",
                text: { body: `Hola ñandú ${i}` },
              })),
            },
          },
        ],
      },
    ],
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

// --- GET: verificación de Meta ---

test("verificación: token correcto → 200 con el desafío en texto", async () => {
  const url = new URL(
    "https://sonoro.gt/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=secreto-de-la-app&hub.challenge=987654",
  );
  const r = respuestaVerificacion(url, ENTORNO);
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "987654");
  assert.match(r.headers.get("content-type") ?? "", /text\/plain/);
});

test("verificación: token incorrecto, modo distinto, sin desafío o sin entorno → 403", () => {
  const base = "https://sonoro.gt/api/whatsapp/webhook?";
  const casos: [string, EntornoBot | null][] = [
    ["hub.mode=subscribe&hub.verify_token=otro&hub.challenge=1", ENTORNO],
    ["hub.mode=unsubscribe&hub.verify_token=secreto-de-la-app&hub.challenge=1", ENTORNO],
    ["hub.mode=subscribe&hub.challenge=1", ENTORNO],
    ["hub.mode=subscribe&hub.verify_token=secreto-de-la-app", ENTORNO],
    ["hub.mode=subscribe&hub.verify_token=secreto-de-la-app&hub.challenge=1", null],
  ];
  for (const [query, entorno] of casos) {
    assert.equal(respuestaVerificacion(new URL(base + query), entorno).status, 403, query);
  }
});

test("verificación: responde aunque el bot esté apagado (se suscribe antes de encenderlo)", async () => {
  const url = new URL(
    "https://sonoro.gt/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=secreto-de-la-app&hub.challenge=5",
  );
  const r = respuestaVerificacion(url, { ...ENTORNO, habilitado: false });
  assert.equal(r.status, 200);
  assert.equal(await r.text(), "5");
});

// --- POST ---

test("POST: firma inválida → 401 y no se procesa nada", async () => {
  const p = preparar();
  const cuerpo = cuerpoCon(["a"]);
  for (const cabeceras of [
    { id: null, timestamp: null, firma: null },
    { id: null, timestamp: null, firma: "sha256=" + "0".repeat(64) },
    firmar(cuerpo, "otro-secreto"),
  ]) {
    const r = await manejarPost(bytes(cuerpo), cabeceras, p.deps);
    assert.equal(r.status, 401);
  }
  await p.correr();
  assert.equal(p.programado.length, 0);
  assert.equal(p.almacenes.length, 0);
});

test("POST: sin entorno o con el bot apagado → 200 y no se procesa nada", async () => {
  const cuerpo = cuerpoCon(["a"]);
  for (const entorno of [null, { ...ENTORNO, habilitado: false }]) {
    const p = preparar({ entorno });
    const r = await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
    assert.equal(r.status, 200);
    await p.correr();
    assert.equal(p.programado.length, 0);
    assert.equal(p.procesados.length, 0);
  }
});

// Task 5
test.skip("POST: firma válida → 200 antes de procesar; después, en orden y un almacén por evento", async () => {
  const p = preparar();
  const cuerpo = cuerpoCon(["a", "b", "c"]);
  const r = await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
  assert.equal(r.status, 200);
  // Nada corrió todavía: el trabajo quedó programado para después de la respuesta.
  assert.equal(p.procesados.length, 0);
  assert.equal(p.programado.length, 1);

  await p.correr();
  assert.deepEqual(
    p.procesados.map((x) => x.id),
    ["a", "b", "c"],
  );
  assert.equal(p.almacenes.length, 3);
  assert.equal(new Set(p.procesados.map((x) => x.almacen)).size, 3);
  p.procesados.forEach((x, i) => assert.equal(x.almacen, p.almacenes[i]));
});

// Task 5
test.skip("POST: los eventos de un POST van uno tras otro, nunca a la vez", async () => {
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
  const cuerpo = cuerpoCon(["a", "b", "c"]);
  await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
  await p.correr();
  assert.equal(maximo, 1);
  assert.deepEqual(orden, ["a", "b", "c"]);
});

// Task 5
test.skip("POST: un evento que lanza no detiene al siguiente, y el log no trae texto ni número", async (t) => {
  const errores: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    errores.push(args.map(String).join(" "));
  });
  const vistos: string[] = [];
  const p = preparar({
    procesar: async (e) => {
      vistos.push(e.id);
      if (e.id === "a") throw new Error("Redis cayó con wa:chat:50252955555 y «Hola ñandú 0»");
    },
  });
  const cuerpo = cuerpoCon(["a", "b"]);
  const r = await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
  assert.equal(r.status, 200);
  await p.correr();
  assert.deepEqual(vistos, ["a", "b"]);
  assert.equal(errores.length, 1);
  assert.doesNotMatch(errores[0], /50252955555/);
  assert.doesNotMatch(errores[0], /ñandú/);
  assert.match(errores[0], /5555/);
});

// Task 5
test.skip("POST: si crear las dependencias lanza (falta Upstash), se registra y sigue", async (t) => {
  const errores: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    errores.push(args.map(String).join(" "));
  });
  const p = preparar();
  let llamadas = 0;
  const deps = {
    ...p.deps,
    crearDeps: (entorno: EntornoBot) => {
      llamadas += 1;
      if (llamadas === 1) throw new Error("Falta la conexión a Upstash Redis");
      return p.deps.crearDeps(entorno);
    },
  };
  const cuerpo = cuerpoCon(["a", "b"]);
  await manejarPost(bytes(cuerpo), firmar(cuerpo), deps);
  await p.correr();
  assert.deepEqual(
    p.procesados.map((x) => x.id),
    ["b"],
  );
  assert.equal(errores.length, 1);
});

// Task 5
test.skip("POST: firma válida pero JSON roto o sin mensajes → 200 y nada programado", async () => {
  for (const cuerpo of ["{no es json", JSON.stringify({ object: "whatsapp_business_account" })]) {
    const p = preparar();
    const r = await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
    assert.equal(r.status, 200);
    assert.equal(p.programado.length, 0);
  }
});

// Task 5
test.skip("POST: la firma se verifica sobre los bytes tal como llegaron", async () => {
  const p = preparar();
  const cuerpo = cuerpoCon(["a"]);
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

  ahora += 28_000; // quedan 2 s
  await assert.rejects(cliente.beta.messages.create({ model: "m" } as never), {
    name: "plazo_agotado",
  });
  assert.equal(llamadas.length, 2);
});

test("verificación: token de mismo largo pero distinto → 403", () => {
  const url = new URL(
    "https://sonoro.gt/api/whatsapp/webhook?hub.mode=subscribe&hub.verify_token=verificar-124&hub.challenge=1",
  );
  assert.equal(respuestaVerificacion(url, ENTORNO).status, 403);
});

// Task 5
test.skip("POST: pasado el plazo de Claude no se empiezan más eventos; el log dice solo cuántos", async (t) => {
  const errores: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => {
    errores.push(args.map(String).join(" "));
  });
  let ahora = INICIO;
  const vistos: string[] = [];
  const p = preparar({
    reloj: () => ahora,
    procesar: async (e) => {
      vistos.push(e.id);
      // El primero se come el tiempo: termina justo en el plazo.
      if (e.id === "a") ahora = venceClaude(INICIO);
    },
  });
  const cuerpo = cuerpoCon(["a", "b", "c"]);
  await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
  await p.correr();
  assert.deepEqual(vistos, ["a"]);
  assert.equal(errores.length, 1);
  assert.match(errores[0], /\b2\b/);
  assert.doesNotMatch(errores[0], /50252955555|ñandú|5555/);
});

// Task 5
test.skip("POST: antes del plazo se procesan todos", async () => {
  let ahora = INICIO;
  const vistos: string[] = [];
  const p = preparar({
    reloj: () => ahora,
    procesar: async (e) => {
      vistos.push(e.id);
      ahora += 10_000;
    },
  });
  const cuerpo = cuerpoCon(["a", "b", "c"]);
  await manejarPost(bytes(cuerpo), firmar(cuerpo), p.deps);
  await p.correr();
  assert.deepEqual(vistos, ["a", "b", "c"]);
});
