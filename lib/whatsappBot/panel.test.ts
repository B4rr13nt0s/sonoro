import test from "node:test";
import assert from "node:assert/strict";

import { crearAlmacenMemoria, crearDatosMemoria } from "./almacen-memoria.ts";
import type { EntradaHistorial } from "./almacen.ts";
import { aplicarEvento, pasarAByron } from "./dueno.ts";
import {
  avisoDelPanel,
  buscarNumeroDeChat,
  configDelFormulario,
  desdeLegible,
  filasDelPanel,
  devolverChat,
  idDeChat,
  numeroEnmascarado,
  numeroValido,
  ultimoMensajeLegible,
} from "./panel.ts";
import { leerEntornoBot } from "./config.ts";
import { situacionDelBot, textoSinChats, tituloChats } from "./vistaPanel.ts";
import { ESCRITURA_MS } from "./procesar.ts";

test("tituloChats: el número de Sonoro en su forma local", () => {
  assert.equal(tituloChats("50252955555"), "Chats del 5295-5555");
  assert.equal(tituloChats("+502 5295-5555"), "Chats del 5295-5555");
  assert.equal(tituloChats("15551234567"), "Chats del 15551234567");
  assert.equal(tituloChats(""), "Chats");
});

const NUMERO = "50252951234";
const SECRETO = "contrasena-del-bot-larga";
// 18 de diciembre de 2026, 10:42 en Guatemala (UTC−6).
const AHORA = new Date("2026-12-18T16:42:00Z");

test("el número se enmascara salvo los últimos cuatro dígitos", () => {
  assert.equal(numeroEnmascarado("50252951234"), "+502 •••• 1234");
  assert.equal(numeroEnmascarado("50298769876"), "+502 •••• 9876");
  // De otro país no se dice ni el código: solo los cuatro últimos.
  assert.equal(numeroEnmascarado("15551234567"), "•••• 4567");
  for (const n of ["50252951234", "15551234567"]) {
    assert.doesNotMatch(numeroEnmascarado(n), /\d{5,}/);
  }
});

test("«desde» va en hora de Guatemala: hoy, ayer o la fecha", () => {
  assert.equal(desdeLegible(new Date("2026-12-18T16:42:00Z").getTime(), AHORA), "hoy 10:42");
  // 23:05 del 17 en Guatemala es ya el 18 en UTC: el día lo decide Guatemala.
  assert.equal(desdeLegible(new Date("2026-12-18T05:05:00Z").getTime(), AHORA), "ayer 23:05");
  assert.equal(desdeLegible(new Date("2026-12-17T15:13:00Z").getTime(), AHORA), "ayer 09:13");
  assert.equal(desdeLegible(new Date("2026-12-12T15:13:00Z").getTime(), AHORA), "12 dic 09:13");
  assert.equal(desdeLegible(new Date("2026-01-03T06:00:00Z").getTime(), AHORA), "3 ene 00:00");
});

test("el id de un chat es opaco, estable y depende del secreto", () => {
  const id = idDeChat(NUMERO, SECRETO);
  assert.match(id, /^[0-9a-f]{32}$/);
  assert.equal(idDeChat(NUMERO, SECRETO), id);
  assert.notEqual(idDeChat("50298769876", SECRETO), id);
  assert.notEqual(idDeChat(NUMERO, "otra-contrasena-larga"), id);
  assert.ok(!id.includes("1234"));
});

test("el id vuelve a su número solo entre los chats dados", () => {
  const numeros = ["50298769876", NUMERO];
  assert.equal(buscarNumeroDeChat(numeros, idDeChat(NUMERO, SECRETO), SECRETO), NUMERO);
  assert.equal(buscarNumeroDeChat(["50298769876"], idDeChat(NUMERO, SECRETO), SECRETO), null);
  assert.equal(buscarNumeroDeChat(numeros, idDeChat(NUMERO, "otro-secreto-largo"), SECRETO), null);
  for (const malo of ["", "xyz", NUMERO, "0".repeat(32)]) {
    assert.equal(buscarNumeroDeChat(numeros, malo, SECRETO), null);
  }
});

test("un número válido es solo dígitos y de largo razonable", () => {
  assert.ok(numeroValido(NUMERO));
  assert.ok(numeroValido("12345678"));
  for (const malo of ["", "1234567", "1".repeat(16), "+50252951234", "5025 2951234", "abc"]) {
    assert.ok(!numeroValido(malo), `debió rechazar «${malo}»`);
  }
});

test("el último mensaje oculta teléfonos y se acorta", () => {
  const e = (texto: string): EntradaHistorial => ({ autor: "cliente", texto, ts: 0 });
  assert.equal(ultimoMensajeLegible(null), null);
  assert.equal(ultimoMensajeLegible(e("¿me pueden hacer precio?")), "¿me pueden hacer precio?");
  assert.equal(ultimoMensajeLegible(e("llámame al 5295-1234")), "llámame al •••••••");
  const largo = ultimoMensajeLegible(e("a".repeat(500)))!;
  assert.ok(largo.length <= 141);
  assert.ok(largo.endsWith("…"));
});

test("el formulario de configuración pasa por configValida", () => {
  const datos = (o: Record<string, string>) => ({ get: (k: string) => o[k] ?? null });
  assert.deepEqual(configDelFormulario(datos({ modelo: "claude-haiku-5-5", esfuerzo: "high" })), {
    modelo: "claude-haiku-5-5",
    esfuerzo: "high",
  });
  assert.equal(configDelFormulario(datos({ modelo: "claude-opus-5-5", esfuerzo: "low" })), null);
  assert.equal(configDelFormulario(datos({ modelo: "claude-sonnet-5-5", esfuerzo: "max" })), null);
  assert.equal(configDelFormulario(datos({})), null);
});

// ── Devolver al bot ──────────────────────────────────────────────────────────

async function chatConByron() {
  const datos = crearDatosMemoria();
  const almacen = crearAlmacenMemoria(new Map(), datos);
  const base = aplicarEvento(null, { tipo: "devolver" }, AHORA).estado;
  await almacen.guardarChat(
    NUMERO,
    pasarAByron(base, "Pidió hablar con una persona", AHORA),
    Date.now(),
  );
  // El almacén en memoria recorta con el reloj real: horas recientes.
  const t = Date.now();
  await almacen.guardarHistorial(NUMERO, [
    { autor: "cliente", texto: "hola", ts: t - 5, respondida: true },
    { autor: "bot", texto: "Buen día", ts: t - 4 },
    { autor: "cliente", texto: "quiero una persona", ts: t - 3 },
    { autor: "byron", texto: "Con gusto", ts: t - 2 },
    { autor: "cliente", texto: "¿y el precio?", ts: t - 1 },
  ]);
  return { datos, almacen, t };
}

test("devolver pasa el chat al bot y da por contestado lo que el cliente escribió", async () => {
  const { almacen, t } = await chatConByron();
  assert.equal(await devolverChat(almacen, NUMERO, AHORA), "devuelto");

  const estado = await almacen.leerChat(NUMERO);
  assert.equal(estado?.dueno, "bot");
  assert.equal(estado?.motivo, null);
  assert.equal(estado?.desde, AHORA.getTime());
  const historial = await almacen.leerHistorial(NUMERO);
  assert.equal(historial.length, 5);
  for (const h of historial.filter((h) => h.autor === "cliente")) {
    assert.equal(h.respondida, true, `«${h.texto}» quedó pendiente`);
  }
  // Lo del bot y de Byron no cambia.
  assert.deepEqual(historial[1], { autor: "bot", texto: "Buen día", ts: t - 4 });
  assert.deepEqual(historial[3], { autor: "byron", texto: "Con gusto", ts: t - 2 });
  assert.deepEqual(await almacen.chatsConByron(), []);
});

test("devolver no toca un chat que no es de Byron ni uno que no existe", async () => {
  const { almacen } = await chatConByron();
  assert.equal(await devolverChat(almacen, NUMERO, AHORA), "devuelto");
  assert.equal(await devolverChat(almacen, NUMERO, AHORA), "no_es_de_byron");
  assert.equal(await devolverChat(almacen, "50211112222", AHORA), "no_es_de_byron");
  assert.equal(await almacen.leerChat("50211112222"), null);
});

test("devolver rechaza un número mal formado sin leer nada", async () => {
  const { almacen } = await chatConByron();
  assert.equal(await devolverChat(almacen, "+50252951234", AHORA), "numero_invalido");
  assert.equal((await almacen.leerChat(NUMERO))?.dueno, "byron");
});

test("devolver espera el candado de escritura del chat y lo suelta", async () => {
  const candados = new Map<string, { token: string; vence: number }>();
  const datos = crearDatosMemoria();
  const otro = crearAlmacenMemoria(candados, datos);
  const almacen = crearAlmacenMemoria(candados, datos);
  const base = aplicarEvento(null, { tipo: "devolver" }, AHORA).estado;
  await almacen.guardarChat(NUMERO, pasarAByron(base, "Mandó un audio", AHORA), Date.now());

  // Otro procesamiento tiene el candado de escritura: se espera hasta que lo suelte.
  assert.ok(await otro.tomarCandado(`${NUMERO}:escritura`, ESCRITURA_MS));
  let esperas = 0;
  const esperar = async () => {
    esperas += 1;
    if (esperas === 3) await otro.soltarCandado(`${NUMERO}:escritura`);
  };
  assert.equal(await devolverChat(almacen, NUMERO, AHORA, esperar), "devuelto");
  assert.equal(esperas, 3);
  assert.equal(candados.size, 0);
});

test("sin candado de escritura, devolver se rinde y no escribe", async () => {
  const candados = new Map<string, { token: string; vence: number }>();
  const datos = crearDatosMemoria();
  const otro = crearAlmacenMemoria(candados, datos);
  const almacen = crearAlmacenMemoria(candados, datos);
  const base = aplicarEvento(null, { tipo: "devolver" }, AHORA).estado;
  await almacen.guardarChat(NUMERO, pasarAByron(base, "Mandó un audio", AHORA), Date.now());
  assert.ok(await otro.tomarCandado(`${NUMERO}:escritura`, 60_000));

  const original = console.error;
  console.error = () => {};
  try {
    assert.equal(await devolverChat(almacen, NUMERO, AHORA, async () => {}), "sin_candado");
  } finally {
    console.error = original;
  }
  assert.equal((await almacen.leerChat(NUMERO))?.dueno, "byron");
});

// ── Filas de la lista ────────────────────────────────────────────────────────

test("las filas de la lista no llevan el número completo en ningún campo", () => {
  const t = AHORA.getTime();
  const filas = filasDelPanel(
    [
      {
        numero: NUMERO,
        estado: {
          ...aplicarEvento(null, { tipo: "devolver" }, AHORA).estado,
          dueno: "byron",
          motivo: "Mandó un audio",
          desde: t,
        },
        ultimo: { autor: "cliente", texto: "llámame al 52951234", ts: t },
      },
      {
        numero: "50298769876",
        estado: {
          ...aplicarEvento(null, { tipo: "devolver" }, AHORA).estado,
          dueno: "byron",
          motivo: null,
          desde: t - 1000,
        },
        ultimo: null,
      },
    ],
    SECRETO,
    AHORA,
  );
  assert.deepEqual(filas[0], {
    id: idDeChat(NUMERO, SECRETO),
    numero: "+502 •••• 1234",
    desde: "hoy 10:42",
    motivo: "Mandó un audio",
    ultimo: "llámame al •••••••",
    descartada: null,
  });
  assert.equal(filas[1].motivo, null);
  assert.equal(filas[1].ultimo, null);
  assert.doesNotMatch(JSON.stringify(filas), /\d{8,}/);
});

test("las filas van del chat más reciente al más viejo", () => {
  const base = aplicarEvento(null, { tipo: "devolver" }, AHORA).estado;
  const chat = (numero: string, desde: number) => ({
    numero,
    estado: { ...base, dueno: "byron" as const, desde },
    ultimo: null,
  });
  const filas = filasDelPanel([chat("50211111111", 1), chat("50222222222", 3)], SECRETO, AHORA);
  assert.deepEqual(
    filas.map((f) => f.numero),
    ["+502 •••• 2222", "+502 •••• 1111"],
  );
});

test("los avisos del panel salen de una lista fija: nada de la URL se muestra tal cual", () => {
  assert.match(avisoDelPanel("no-devuelto")!, /No se pudo devolver/);
  assert.match(avisoDelPanel("almacen")!, /almacén/);
  for (const otro of [undefined, "", "constructor", "__proto__", "<script>", ["almacen"]]) {
    assert.equal(avisoDelPanel(otro), null);
  }
});

test("el motivo de una fila también oculta un teléfono escrito", () => {
  const t = AHORA.getTime();
  const base = aplicarEvento(null, { tipo: "devolver" }, AHORA).estado;
  const [fila] = filasDelPanel(
    [
      {
        numero: NUMERO,
        estado: { ...base, dueno: "byron", motivo: "Pide que lo llamen al 5295 1234", desde: t },
        ultimo: null,
      },
    ],
    SECRETO,
    AHORA,
  );
  assert.equal(fila.motivo, "Pide que lo llamen al •••••••");
});

test("un chat sin número visible se puede devolver y se muestra sin el BSUID entero", async () => {
  const bsuid = "GT.13491208655302741918";
  assert.equal(numeroValido(bsuid), true);
  assert.equal(numeroValido("GT."), false);
  assert.equal(numeroEnmascarado(bsuid), "Número oculto •••• 1918");
});

test("el panel solo dice que el bot atiende todo cuando de verdad lo hace", () => {
  const entorno = {
    WHATSAPP_BOT_ENABLED: "true",
    ZERNIO_API_KEY: "a",
    ZERNIO_ACCOUNT_ID: "b",
    ZERNIO_WEBHOOK_SECRET: "c",
  };
  const situacion = (
    extra: Record<string, string | undefined> = {},
    pausado = false,
    conexiones = { almacen: true, claude: true },
  ) => situacionDelBot(leerEntornoBot({ ...entorno, ...extra }), { ...conexiones, pausado });
  assert.equal(situacion({}, false, { almacen: false, claude: true }), "sin_almacen");
  assert.equal(situacion({}, false, { almacen: true, claude: false }), "sin_claude");
  assert.equal(
    situacion({ WHATSAPP_BOT_NUMEROS_PRUEBA: "50211112222" }, false, {
      almacen: false,
      claude: true,
    }),
    "sin_almacen",
  );
  assert.equal(situacion(), "encendido");
  assert.equal(situacion({}, true), "pausado");
  assert.equal(situacion({ WHATSAPP_BOT_ENABLED: undefined }), "apagado");
  assert.equal(situacion({ ZERNIO_API_KEY: "" }), "sin_configurar");
  assert.equal(situacion({ WHATSAPP_BOT_NUMEROS_PRUEBA: "+502 1111-2222" }), "prueba");

  assert.match(textoSinChats("encendido"), /el bot los atiende todos/);
  for (const s of [
    "pausado",
    "apagado",
    "sin_configurar",
    "sin_almacen",
    "sin_claude",
    "prueba",
  ] as const) {
    assert.doesNotMatch(textoSinChats(s), /el bot los atiende/);
  }
});
