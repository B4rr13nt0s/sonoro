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
import { devolverChat } from "./panel.ts";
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
  await a.guardarChat("503", estado("bot"), Date.now());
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
  // Un eco sin texto (una foto de Byron): es un mensaje, pero no entra al historial.
  await a.guardarChat("502", estado("byron"), Date.now());
  const lista = await a.chatsConByron();
  assert.equal(lista[0].ultimo, null);
});

test("leerChat devuelve null si no existe y lo guardado si existe", async () => {
  const a = crearAlmacenMemoria();
  assert.equal(await a.leerChat("502"), null);
  await a.guardarChat("502", estado("bot"), Date.now());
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

test("estadoChatValido conserva conversacion si es texto no vacío y la omite si no", () => {
  const con = { ...estado("bot"), conversacion: "conv1" };
  assert.deepEqual(estadoChatValido(con), con);
  for (const conversacion of [42, "", undefined]) {
    const leido = estadoChatValido({ ...estado("bot"), conversacion });
    assert.ok(leido, String(conversacion));
    assert.equal(Object.hasOwn(leido, "conversacion"), false, String(conversacion));
  }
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

// Lo que promete /legal/privacidad: el número, los mensajes y el resumen se
// guardan hasta 30 días después del ÚLTIMO mensaje; ningún mensaje se lee con
// más de 30 días. Un solo ancla para las dos claves.

test("las dos vidas son de 30 días", () => {
  assert.equal(VIDA_HISTORIAL_MS, 30 * DIA);
  assert.equal(VIDA_CHAT_MS, 30 * DIA);
});

test("vencimientoHistorial: la clave vence 30 días después del último mensaje", () => {
  const t0 = 1_000_000_000_000;
  assert.equal(vencimientoHistorial([]), null);
  assert.equal(
    vencimientoHistorial([entrada(t0, "día 0"), entrada(t0 + 29 * DIA, "día 29")]),
    t0 + 59 * DIA,
  );
});

test("vencimientoChat: 30 días después del último mensaje; sin mensajes, null", () => {
  const t0 = 1_000_000_000_000;
  const historial = [entrada(t0, "a"), entrada(t0 + 5 * DIA, "b")];
  assert.equal(vencimientoChat(historial), t0 + 35 * DIA);
  // Un mensaje que no entra al historial (eco sin texto) también es ancla.
  assert.equal(vencimientoChat(historial, t0 + 7 * DIA), t0 + 37 * DIA);
  assert.equal(vencimientoChat([], t0 + 2 * DIA), t0 + 32 * DIA);
  // Sin ningún mensaje no hay ancla: la escritura conserva el vencimiento.
  assert.equal(vencimientoChat([]), null);
});

test("almacén: un mensaje de más de 30 días no se lee, y la clave se va con el último", async () => {
  const t0 = 1_000_000_000_000;
  let ahora = t0;
  const datos = crearDatosMemoria();
  const a = crearAlmacenMemoria(new Map(), datos, () => ahora);
  await a.guardarHistorial("502", [entrada(t0, "día 0")]);
  ahora = t0 + 29 * DIA;
  await a.guardarHistorial("502", [...(await a.leerHistorial("502")), entrada(ahora, "día 29")]);
  // El día 30 el del día 0 ya no se lee, y el del día 29 sigue: el contexto
  // de un chat activo no se pierde.
  ahora = t0 + 30 * DIA + 1;
  assert.deepEqual(
    (await a.leerHistorial("502")).map((e) => e.texto),
    ["día 29"],
  );
  ahora = t0 + 59 * DIA - 1;
  assert.deepEqual(
    (await a.leerHistorial("502")).map((e) => e.texto),
    ["día 29"],
  );
  // La clave entera vence, como `pxat` en Upstash.
  ahora = t0 + 59 * DIA;
  assert.deepEqual(await a.leerHistorial("502"), []);
  assert.equal(datos.historiales.has("502"), false);
});

test("almacén: guardar un historial vacío borra la clave", async () => {
  const t0 = 1_000_000_000_000;
  let ahora = t0;
  const datos = crearDatosMemoria();
  const a = crearAlmacenMemoria(new Map(), datos, () => ahora);
  await a.guardarHistorial("502", [entrada(t0, "hola")]);
  ahora = t0 + 31 * DIA;
  await a.guardarHistorial("502", [entrada(t0, "hola")]);
  assert.equal(datos.historiales.has("502"), false);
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
  ahora = t0 + 30 * DIA;
  assert.equal(await a.leerChat("502"), null);
});

test("almacén: una escritura que no es un mensaje no crea el resumen", async () => {
  const t0 = 1_000_000_000_000;
  const datos = crearDatosMemoria();
  const a = crearAlmacenMemoria(new Map(), datos, () => t0);
  await a.guardarChat("502", estado("bot"));
  assert.equal(await a.leerChat("502"), null);
  assert.equal(datos.chats.has("502"), false);
});

test("almacén: «Devolver» no alarga nada, ni el día 25 ni el 35 (revisión)", async () => {
  const NUM = "50252955555";
  for (const diaDevolver of [25, 35]) {
    const t0 = 1_000_000_000_000;
    let ahora = t0;
    const datos = crearDatosMemoria();
    const a = crearAlmacenMemoria(new Map(), datos, () => ahora);
    await a.guardarHistorial(NUM, [entrada(t0, "día 0")]);
    await a.guardarChat(NUM, estado("bot"));
    ahora = t0 + 20 * DIA;
    await a.guardarHistorial(NUM, [...(await a.leerHistorial(NUM)), entrada(ahora, "día 20")]);
    await a.guardarChat(NUM, estado("byron"));
    ahora = t0 + diaDevolver * DIA;
    const r = await devolverChat(a, NUM, new Date(ahora), async () => {});
    assert.equal(r, "devuelto", `día ${diaDevolver}`);
    ahora = t0 + 50 * DIA - 1;
    assert.equal((await a.leerChat(NUM))?.dueno, "bot", `día ${diaDevolver}`);
    ahora = t0 + 50 * DIA;
    assert.equal(await a.leerChat(NUM), null, `día ${diaDevolver}`);
    assert.deepEqual(await a.leerHistorial(NUM), [], `día ${diaDevolver}`);
    assert.equal(datos.chats.has(NUM) || datos.historiales.has(NUM), false);
  }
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

test("almacén: un chat sin historial (foto de Byron el día 0) devuelto el día 25 vence el día 30", async () => {
  const NUM = "50252955555";
  const t0 = 1_000_000_000_000;
  let ahora = t0;
  const datos = crearDatosMemoria();
  const a = crearAlmacenMemoria(new Map(), datos, () => ahora);
  // El eco sin texto no entra al historial: el ancla es solo `ultimoMensaje`.
  await a.guardarChat(NUM, estado("byron"), t0);
  assert.deepEqual(await a.leerHistorial(NUM), []);
  ahora = t0 + 25 * DIA;
  assert.equal(await devolverChat(a, NUM, new Date(ahora), async () => {}), "devuelto");
  ahora = t0 + 30 * DIA - 1;
  assert.equal((await a.leerChat(NUM))?.dueno, "bot");
  ahora = t0 + 30 * DIA;
  assert.equal(await a.leerChat(NUM), null);
  assert.equal(datos.chats.has(NUM) || datos.historiales.has(NUM), false);
});

test("envíos pendientes: una huella anotada se consume una sola vez", async () => {
  const a = crearAlmacenMemoria();
  assert.equal(await a.consumirEnvio("502", "h1"), false);
  await a.anotarEnvio("502", "h1", 120_000);
  await a.anotarEnvio("502", "h2", 120_000);
  assert.equal(await a.consumirEnvio("503", "h1"), false, "es de otro número");
  assert.equal(await a.consumirEnvio("502", "h2"), true);
  assert.equal(await a.consumirEnvio("502", "h1"), true);
  assert.equal(await a.consumirEnvio("502", "h1"), false);
});

test("envíos pendientes: vencen con su vida", async () => {
  const t0 = 1_000_000_000_000;
  let ahora = t0;
  const a = crearAlmacenMemoria(new Map(), crearDatosMemoria(), () => ahora);
  await a.anotarEnvio("502", "h1", 120_000);
  ahora = t0 + 120_000;
  assert.equal(await a.consumirEnvio("502", "h1"), false);
});

test("estadoChatValido: la respuesta descartada se conserva entera; a medias, se omite", () => {
  const con = { ...estado("byron"), descartada: { texto: "Llega mañana", porque: "Promesa" } };
  assert.deepEqual(estadoChatValido(con), con);
  for (const descartada of ["x", null, { texto: "solo" }]) {
    const leido = estadoChatValido({ ...estado("byron"), descartada });
    assert.ok(leido && !("descartada" in leido));
  }
});
