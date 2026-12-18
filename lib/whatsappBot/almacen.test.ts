import test from "node:test";
import assert from "node:assert/strict";

import {
  estadoChatValido,
  hayConexionUpstash,
  recortarHistorial,
  vencimientoChat,
  vencimientoHistorial,
  VIDA_CHAT_MS,
  VIDA_HISTORIAL_MS,
  type EntradaHistorial,
} from "./almacen.ts";
import { crearAlmacenMemoria, crearDatosMemoria, type CandadosMemoria } from "./almacen-memoria.ts";
import type { EstadoChat } from "./dueno.ts";

const DIA = 24 * 60 * 60 * 1000;

function estado(dueno: "bot" | "byron"): EstadoChat {
  return {
    dueno,
    motivo: null,
    desde: 1,
    dia: "2026-12-17",
    respuestasHoy: 0,
    precios: { productos: [], otros: [] },
  };
}

function entrada(ts: number, texto = "x"): EntradaHistorial {
  return { autor: "cliente", texto, ts };
}

test("recortarHistorial: 35 entradas dejan las últimas 30", () => {
  const ahora = 1_000_000_000_000;
  const entradas = Array.from({ length: 35 }, (_, i) => entrada(ahora - 1000 + i, `m${i}`));
  const r = recortarHistorial(entradas, ahora);
  assert.equal(r.length, 30);
  assert.equal(r[0].texto, "m5");
  assert.equal(r[29].texto, "m34");
});

test("recortarHistorial: quita lo de hace más de 30 días", () => {
  const ahora = 1_000_000_000_000;
  const r = recortarHistorial(
    [entrada(ahora - 31 * DIA, "viejo"), entrada(ahora - DIA, "nuevo")],
    ahora,
  );
  assert.deepEqual(
    r.map((e) => e.texto),
    ["nuevo"],
  );
});

test("marcarVisto: true la primera vez, false la segunda", async () => {
  const a = crearAlmacenMemoria();
  assert.equal(await a.marcarVisto("wamid.1"), true);
  assert.equal(await a.marcarVisto("wamid.1"), false);
  assert.equal(await a.marcarVisto("wamid.2"), true);
});

test("candado: el segundo falla hasta soltarlo", async () => {
  const a = crearAlmacenMemoria();
  assert.equal(await a.tomarCandado("502", 5000), true);
  assert.equal(await a.tomarCandado("502", 5000), false);
  assert.equal(await a.tomarCandado("503", 5000), true);
  await a.soltarCandado("502");
  assert.equal(await a.tomarCandado("502", 5000), true);
});

test("guardarChat: byron entra a chatsConByron y bot lo saca", async () => {
  const a = crearAlmacenMemoria();
  await a.guardarHistorial("502", [entrada(Date.now(), "hola"), entrada(Date.now(), "último")]);
  await a.guardarChat("502", estado("byron"));
  await a.guardarChat("503", estado("bot"));
  let lista = await a.chatsConByron();
  assert.equal(lista.length, 1);
  assert.equal(lista[0].numero, "502");
  assert.equal(lista[0].ultimo?.texto, "último");
  await a.guardarChat("502", estado("bot"));
  lista = await a.chatsConByron();
  assert.equal(lista.length, 0);
});

test("chatsConByron: sin historial el último es null", async () => {
  const a = crearAlmacenMemoria();
  await a.guardarChat("502", estado("byron"));
  const lista = await a.chatsConByron();
  assert.equal(lista[0].ultimo, null);
});

test("leerChat devuelve null si no existe y lo guardado si existe", async () => {
  const a = crearAlmacenMemoria();
  assert.equal(await a.leerChat("502"), null);
  await a.guardarChat("502", estado("bot"));
  assert.deepEqual(await a.leerChat("502"), estado("bot"));
});

test("guardarHistorial recorta", async () => {
  const a = crearAlmacenMemoria();
  const ahora = Date.now();
  await a.guardarHistorial(
    "502",
    Array.from({ length: 35 }, (_, i) => entrada(ahora, `m${i}`)),
  );
  assert.equal((await a.leerHistorial("502")).length, 30);
  assert.deepEqual(await a.leerHistorial("999"), []);
});

test("pausa y config", async () => {
  const a = crearAlmacenMemoria();
  assert.equal(await a.leerPausa(), false);
  await a.ponerPausa(true);
  assert.equal(await a.leerPausa(), true);
  await a.ponerPausa(false);
  assert.equal(await a.leerPausa(), false);
  assert.equal(await a.leerConfig(), null);
  await a.guardarConfig({ modelo: "claude-haiku-5-5", esfuerzo: "medium" });
  assert.deepEqual(await a.leerConfig(), { modelo: "claude-haiku-5-5", esfuerzo: "medium" });
});

test("candado en memoria: vence con ms y el primer dueño no suelta el del segundo", async () => {
  const compartidos: CandadosMemoria = new Map();
  const turno1 = crearAlmacenMemoria(compartidos);
  const turno2 = crearAlmacenMemoria(compartidos);
  assert.equal(await turno1.tomarCandado("502", 20), true);
  await new Promise((r) => setTimeout(r, 40));
  // Ya venció: otro turno lo toma.
  assert.equal(await turno2.tomarCandado("502", 5000), true);
  // El primer turno termina tarde: no debe soltar el candado del segundo.
  await turno1.soltarCandado("502");
  assert.equal(await turno1.tomarCandado("502", 5000), false);
  await turno2.soltarCandado("502");
  assert.equal(await turno1.tomarCandado("502", 5000), true);
});

test("leerConfig con un valor inválido devuelve null", async () => {
  const a = crearAlmacenMemoria();
  await a.guardarConfig({ modelo: "no-existe", esfuerzo: "low" } as never);
  assert.equal(await a.leerConfig(), null);
});

test("estadoChatValido: precios con la forma nueva pasan; la vieja (number[]) se lee como null", () => {
  const bueno = { ...estado("bot"), precios: { productos: [245000], otros: [40834] } };
  assert.deepEqual(estadoChatValido(bueno), bueno);
  assert.equal(estadoChatValido({ ...estado("bot"), precios: [245000] }), null);
  assert.equal(
    estadoChatValido({ ...estado("bot"), precios: { productos: ["x"], otros: [] } }),
    null,
  );
  assert.equal(estadoChatValido({ ...estado("bot"), precios: { productos: [] } }), null);
  assert.equal(estadoChatValido({ ...estado("bot"), precios: null }), null);
});

test("candado en memoria: dos claves del mismo número son independientes", async () => {
  const compartidos: CandadosMemoria = new Map();
  const a = crearAlmacenMemoria(compartidos);
  const b = crearAlmacenMemoria(compartidos);
  assert.equal(await a.tomarCandado("502", 5000), true);
  assert.equal(await b.tomarCandado("502:escritura", 5000), true);
  assert.equal(await a.tomarCandado("502:escritura", 5000), false);
  await b.soltarCandado("502:escritura");
  assert.equal(await a.tomarCandado("502:escritura", 5000), true);
  // Soltar una clave no suelta la otra.
  await a.soltarCandado("502:escritura");
  assert.equal(await b.tomarCandado("502", 5000), false);
});

test("almacenes en memoria con datos compartidos ven lo mismo, como un solo Redis", async () => {
  const datos = crearDatosMemoria();
  const a = crearAlmacenMemoria(new Map(), datos);
  const b = crearAlmacenMemoria(new Map(), datos);
  await a.guardarHistorial("502", [{ autor: "cliente", texto: "hola", ts: Date.now() }]);
  await a.guardarChat("502", estado("byron"));
  await a.ponerPausa(true);
  assert.equal(await a.marcarVisto("m1"), true);
  assert.equal((await b.leerHistorial("502")).length, 1);
  assert.equal((await b.leerChat("502"))?.dueno, "byron");
  assert.equal(await b.leerPausa(), true);
  assert.equal(await b.marcarVisto("m1"), false);
  assert.equal((await b.chatsConByron()).length, 1);
});

test("hayConexionUpstash: hace falta la URL y el token, de Vercel o de Upstash", () => {
  assert.equal(hayConexionUpstash({}), false);
  assert.equal(hayConexionUpstash({ KV_REST_API_URL: "https://x", KV_REST_API_TOKEN: "" }), false);
  assert.equal(hayConexionUpstash({ KV_REST_API_URL: "https://x", KV_REST_API_TOKEN: "t" }), true);
  assert.equal(
    hayConexionUpstash({ UPSTASH_REDIS_REST_URL: "https://x", UPSTASH_REDIS_REST_TOKEN: "t" }),
    true,
  );
});

// Lo que promete /legal/privacidad: nada de la conversación queda más de 30
// días después de su último mensaje, y ningún mensaje se guarda ni se lee con
// más de 30 días.

test("las dos vidas son de 30 días", () => {
  assert.equal(VIDA_HISTORIAL_MS, 30 * DIA);
  assert.equal(VIDA_CHAT_MS, 30 * DIA);
});

test("vencimientoHistorial: la clave vence cuando su mensaje más viejo cumple 30 días", () => {
  const t0 = 1_000_000_000_000;
  assert.equal(vencimientoHistorial([]), null);
  assert.equal(
    vencimientoHistorial([entrada(t0, "día 0"), entrada(t0 + 29 * DIA, "día 29")]),
    t0 + 30 * DIA,
  );
  // Reescrito el día 29, el mensaje del día 0 ya no vive hasta el día 59.
  const reescrito = recortarHistorial(
    [entrada(t0, "día 0"), entrada(t0 + 29 * DIA, "día 29")],
    t0 + 29 * DIA,
  );
  assert.ok(vencimientoHistorial(reescrito)! <= t0 + 30 * DIA);
});

test("vencimientoChat: 30 días después del último mensaje, no de la última escritura", () => {
  const t0 = 1_000_000_000_000;
  const historial = [entrada(t0, "a"), entrada(t0 + 5 * DIA, "b")];
  // «Devolver al bot» el día 20 no alarga la vida del resumen.
  assert.equal(vencimientoChat(historial, t0 + 20 * DIA), t0 + 35 * DIA);
  // Sin mensajes guardados: 30 días desde ahora.
  assert.equal(vencimientoChat([], t0), t0 + 30 * DIA);
});

test("almacén: no se lee un mensaje de más de 30 días, aunque siga guardado", async () => {
  const t0 = 1_000_000_000_000;
  let ahora = t0;
  const datos = crearDatosMemoria();
  const a = crearAlmacenMemoria(new Map(), datos, () => ahora);
  await a.guardarHistorial("502", [entrada(t0, "día 0")]);
  ahora = t0 + 29 * DIA;
  await a.guardarHistorial("502", [...(await a.leerHistorial("502")), entrada(ahora, "día 29")]);
  ahora = t0 + 30 * DIA + 1;
  assert.deepEqual(
    (await a.leerHistorial("502")).map((e) => e.texto),
    ["día 29"],
  );
  ahora = t0 + 60 * DIA;
  assert.deepEqual(await a.leerHistorial("502"), []);
});

test("almacén: el resumen del chat vence 30 días después del último mensaje", async () => {
  const t0 = 1_000_000_000_000;
  let ahora = t0;
  const a = crearAlmacenMemoria(new Map(), crearDatosMemoria(), () => ahora);
  await a.guardarHistorial("502", [entrada(t0, "hola")]);
  await a.guardarChat("502", estado("byron"));
  ahora = t0 + 20 * DIA;
  await a.guardarChat("502", estado("bot")); // devolver al bot: no es un mensaje
  ahora = t0 + 30 * DIA - 1;
  assert.equal((await a.leerChat("502"))?.dueno, "bot");
  ahora = t0 + 30 * DIA + 1;
  assert.equal(await a.leerChat("502"), null);
});

test("almacén: un chat con Byron sin mensajes en 30 días vuelve solo al bot", async () => {
  const t0 = 1_000_000_000_000;
  let ahora = t0;
  const a = crearAlmacenMemoria(new Map(), crearDatosMemoria(), () => ahora);
  await a.guardarHistorial("502", [entrada(t0, "quiero hablar con alguien")]);
  await a.guardarChat("502", estado("byron"));
  assert.equal((await a.chatsConByron()).length, 1);
  ahora = t0 + 31 * DIA;
  assert.deepEqual(await a.chatsConByron(), []);
  assert.equal(await a.leerChat("502"), null);
});
