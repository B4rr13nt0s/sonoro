import test, { mock } from "node:test";
import assert from "node:assert/strict";

import type { ResultadoTurno } from "./agente.ts";
import { crearAlmacenMemoria, crearDatosMemoria, type CandadosMemoria } from "./almacen-memoria.ts";
import type { EntornoBot } from "./config.ts";
import {
  MOTIVO_ENVIO_FALLIDO,
  MOTIVO_ENVIO_INCIERTO,
  MOTIVO_FOTO_PEDIDA,
  MOTIVO_SIN_VUELTAS,
  MOTIVO_TOPE,
  TOPE_DIARIO,
  diaGuatemala,
  type EstadoChat,
} from "./dueno.ts";
import {
  ESCRITURA_MS,
  ESPERA_RAFAGA_MS,
  MAX_VUELTAS,
  procesarEvento,
  type Dependencias,
} from "./procesar.ts";
import { devolverChat } from "./panel.ts";
import { PRIMERA_LINEA_PEDIDO } from "../whatsapp/message.ts";
import { FRASE_ESPERA, FRASE_TRASPASO } from "./textos.ts";
import type { EventoWhatsApp } from "./webhook.ts";

const NUM = "50252955555";
// La hora real: el almacén recorta el historial contra Date.now() (30 días).
const AHORA = new Date();
const HOY = diaGuatemala(AHORA);

const entorno: EntornoBot = {
  habilitado: true,
  apiKey: "t",
  accountId: "1",
  webhookSecret: "s",
  numerosPrueba: null,
};

const texto = (id: string, t: string, numero = NUM): EventoWhatsApp => ({
  tipo: "texto",
  id,
  numero,
  texto: t,
  ts: AHORA.getTime(),
});

type ParamTurno = Parameters<Dependencias["turno"]>[0];

const sinPrecios = { productos: [], otros: [] };
const respuestaTexto = (t = "Con gusto le ayudo."): ResultadoTurno => ({
  tipo: "texto",
  texto: t,
  precios: sinPrecios,
});

// Como en producción: cada invocación (cada `m.deps`) tiene su propia instancia
// del almacén —con sus propios tokens de candado— y todas comparten los datos
// y los candados, como un solo Redis.
function montar(extra: Partial<Dependencias> = {}, reloj: () => number = Date.now) {
  const candados: CandadosMemoria = new Map();
  const datos = crearDatosMemoria();
  const almacen = crearAlmacenMemoria(candados, datos, reloj);
  const enviados: { numero: string; texto: string }[] = [];
  const destinos: Parameters<Dependencias["enviar"]>[0][] = [];
  const turnos: ParamTurno[] = [];
  let siguiente = 0;
  let responder: (p: ParamTurno) => Promise<ResultadoTurno> = async () => respuestaTexto();
  const nuevasDeps = (): Dependencias => ({
    almacen: crearAlmacenMemoria(candados, datos, reloj),
    entorno,
    enviar: async (destino, t) => {
      enviados.push({ numero: destino.numero, texto: t });
      destinos.push(destino);
      siguiente += 1;
      return `wamid.bot${siguiente}`;
    },
    turno: async (p) => {
      turnos.push(structuredClone(p));
      return responder(p);
    },
    // Una vuelta del bucle de eventos: lo que está en curso avanza primero.
    esperar: () => new Promise<void>((r) => setImmediate(r)),
    ahora: () => AHORA,
    ...extra,
  });
  return {
    almacen,
    /** Dependencias de una invocación nueva (un almacén nuevo sobre los mismos datos). */
    get deps() {
      return nuevasDeps();
    },
    enviados,
    destinos,
    turnos,
    alResponder(f: (p: ParamTurno) => Promise<ResultadoTurno>) {
      responder = f;
    },
  };
}

function estado(parcial: Partial<EstadoChat> = {}): EstadoChat {
  return {
    dueno: "bot",
    motivo: null,
    desde: 0,
    dia: HOY,
    respuestasHoy: 0,
    precios: { productos: [], otros: [] },
    ...parcial,
  };
}

const tic = () => new Promise<void>((r) => setImmediate(r));

test("texto nuevo: un envío con el texto del turno; historial con cliente y bot", async () => {
  const m = montar();
  await procesarEvento(texto("m1", "hola"), m.deps);
  assert.deepEqual(m.enviados, [{ numero: NUM, texto: "Con gusto le ayudo." }]);
  assert.equal(m.turnos.length, 1);
  const hist = await m.almacen.leerHistorial(NUM);
  assert.deepEqual(
    hist.map((h) => [h.autor, h.texto]),
    [
      ["cliente", "hola"],
      ["bot", "Con gusto le ayudo."],
    ],
  );
  assert.equal(hist[0].respondida, true);
  const e = await m.almacen.leerChat(NUM);
  assert.equal(e?.respuestasHoy, 1);
  assert.equal(e?.dueno, "bot");
});

test("el mismo evento dos veces: un solo envío", async () => {
  const m = montar();
  await procesarEvento(texto("m1", "hola"), m.deps);
  await procesarEvento(texto("m1", "hola"), m.deps);
  assert.equal(m.enviados.length, 1);
  assert.equal(m.turnos.length, 1);
  assert.equal((await m.almacen.leerHistorial(NUM)).filter((h) => h.autor === "cliente").length, 1);
});

test("tres textos seguidos con el candado tomado: un solo turno con los tres y un solo envío", async () => {
  // Solo la primera espera queda pendiente; si otro evento esperara, seguiría solo.
  let soltar: (() => void) | undefined;
  const m = montar({
    esperar: (ms) =>
      soltar || ms !== ESPERA_RAFAGA_MS
        ? new Promise<void>((r) => setImmediate(r))
        : new Promise<void>((r) => {
            soltar = r;
          }),
  });
  const primero = procesarEvento(texto("m1", "hola"), m.deps);
  for (let i = 0; !soltar && i < 50; i++) await tic();
  assert.ok(soltar, "el primer evento espera la ráfaga con el candado tomado");
  // El segundo y el tercero entran mientras el primero espera la ráfaga.
  await procesarEvento(texto("m2", "busco un subwoofer"), m.deps);
  await procesarEvento(texto("m3", "de 12 pulgadas"), m.deps);
  assert.equal(m.turnos.length, 0);
  soltar();
  await primero;
  assert.equal(m.turnos.length, 1);
  assert.deepEqual(
    m.turnos[0].historial.filter((h) => h.autor === "cliente").map((h) => h.texto),
    ["hola", "busco un subwoofer", "de 12 pulgadas"],
  );
  assert.equal(m.enviados.length, 1);
  const hist = await m.almacen.leerHistorial(NUM);
  assert.ok(hist.filter((h) => h.autor === "cliente").every((h) => h.respondida));
});

test("un mensaje que llega durante el turno se contesta en la vuelta siguiente", async () => {
  const m = montar();
  let primera = true;
  m.alResponder(async () => {
    if (primera) {
      primera = false;
      await procesarEvento(texto("m2", "¿y de 10?"), m.deps);
    }
    return respuestaTexto(`r${m.turnos.length}`);
  });
  await procesarEvento(texto("m1", "subwoofer de 12"), m.deps);
  assert.equal(m.turnos.length, 2);
  assert.deepEqual(
    m.enviados.map((e) => e.texto),
    ["r1", "r2"],
  );
  assert.ok(m.turnos[1].historial.some((h) => h.autor === "cliente" && h.texto === "¿y de 10?"));
});

test("la respuesta queda antes del mensaje que llegó mientras se generaba", async () => {
  const m = montar();
  let primera = true;
  m.alResponder(async () => {
    if (primera) {
      primera = false;
      await procesarEvento(texto("m2", "¿y envían a Petén?"), m.deps);
    }
    return respuestaTexto(`r${m.turnos.length}`);
  });
  await procesarEvento(texto("m1", "¿tienen subwoofers de 12?"), m.deps);
  // Al final, el segundo turno la descartaba y volvía a contestar lo anterior.
  assert.deepEqual(
    m.turnos[1].historial.map((h) => [h.autor, h.texto]),
    [
      ["cliente", "¿tienen subwoofers de 12?"],
      ["bot", "r1"],
      ["cliente", "¿y envían a Petén?"],
    ],
  );
});

test("un eco que llega mientras el turno corre: no se envía nada", async () => {
  const m = montar();
  m.alResponder(async () => {
    await procesarEvento(
      { tipo: "eco", id: "e1", numero: NUM, texto: "Yo le atiendo", ts: AHORA.getTime() },
      m.deps,
    );
    return respuestaTexto();
  });
  await procesarEvento(texto("m1", "hola"), m.deps);
  assert.equal(m.enviados.length, 0);
  const e = await m.almacen.leerChat(NUM);
  assert.equal(e?.dueno, "byron");
  const hist = await m.almacen.leerHistorial(NUM);
  assert.deepEqual(
    hist.map((h) => h.autor),
    ["cliente", "byron"],
  );
});

test("el eco de un mensaje que mandó el bot no pasa el chat a Byron", async () => {
  const m = montar();
  await procesarEvento(texto("m1", "hola"), m.deps);
  await procesarEvento(
    { tipo: "eco", id: "wamid.bot1", numero: NUM, texto: "Con gusto le ayudo.", ts: 1 },
    m.deps,
  );
  assert.equal((await m.almacen.leerChat(NUM))?.dueno, "bot");
  assert.equal((await m.almacen.leerHistorial(NUM)).length, 2);
});

test("un eco sin texto en un chat nuevo: el chat queda con Byron aunque no haya historial", async () => {
  const m = montar();
  await procesarEvento(
    { tipo: "eco", id: "e-foto", numero: NUM, texto: null, ts: AHORA.getTime() },
    m.deps,
  );
  assert.equal((await m.almacen.leerChat(NUM))?.dueno, "byron");
  assert.deepEqual(await m.almacen.leerHistorial(NUM), []);
});

test("pedido del carrito: envía la frase de espera y no llama al turno", async () => {
  const m = montar();
  await procesarEvento(
    texto("m1", `${PRIMERA_LINEA_PEDIDO}\n\n1x Algo — Q 10.00\nRef: SNR-A7K2M`),
    m.deps,
  );
  assert.equal(m.turnos.length, 0);
  assert.deepEqual(
    m.enviados.map((e) => e.texto),
    [FRASE_ESPERA],
  );
  const e = await m.almacen.leerChat(NUM);
  assert.equal(e?.dueno, "byron");
  assert.equal(e?.motivo, "Pedido del carrito SNR-A7K2M");
  const hist = await m.almacen.leerHistorial(NUM);
  assert.deepEqual(hist.at(-1), { autor: "bot", texto: FRASE_ESPERA, ts: AHORA.getTime() });
});

test("audio: no envía nada; el chat queda con Byron", async () => {
  const m = montar();
  await procesarEvento(
    { tipo: "no_texto", id: "m1", numero: NUM, clase: "audio", ts: AHORA.getTime() },
    m.deps,
  );
  assert.equal(m.enviados.length, 0);
  assert.equal(m.turnos.length, 0);
  const e = await m.almacen.leerChat(NUM);
  assert.equal(e?.dueno, "byron");
  assert.equal(e?.motivo, "Mandó un audio");
  assert.deepEqual(
    (await m.almacen.leerHistorial(NUM)).map((h) => [h.autor, h.texto]),
    [["cliente", "[audio]"]],
  );
});

test("cada clase que no es texto entra al historial con su etiqueta", async () => {
  const etiquetas = {
    imagen: "[foto]",
    video: "[video]",
    documento: "[documento]",
    sticker: "[sticker]",
    ubicacion: "[ubicación]",
    otro: "[otro]",
  } as const;
  for (const [clase, etiqueta] of Object.entries(etiquetas)) {
    const m = montar();
    await procesarEvento(
      {
        tipo: "no_texto",
        id: clase,
        numero: NUM,
        clase: clase as keyof typeof etiquetas,
        ts: AHORA.getTime(),
      },
      m.deps,
    );
    assert.equal((await m.almacen.leerHistorial(NUM))[0].texto, etiqueta);
  }
});

test("chat con Byron: guarda el mensaje y no llama al turno", async () => {
  const m = montar();
  await m.almacen.guardarChat(NUM, estado({ dueno: "byron", motivo: "x" }), Date.now());
  await procesarEvento(texto("m1", "hola"), m.deps);
  assert.equal(m.turnos.length, 0);
  assert.equal(m.enviados.length, 0);
  assert.equal((await m.almacen.leerHistorial(NUM)).length, 1);
});

test("pausa activa: no llama al turno", async () => {
  const m = montar();
  await m.almacen.ponerPausa(true);
  await procesarEvento(texto("m1", "hola"), m.deps);
  assert.equal(m.turnos.length, 0);
  assert.equal(m.enviados.length, 0);
  assert.equal((await m.almacen.leerHistorial(NUM)).length, 1);
});

test("pausa activa: un mensaje que pasa el chat tampoco manda la frase de espera", async () => {
  const m = montar();
  await m.almacen.ponerPausa(true);
  // Un pedido del carrito pasa el chat con la frase de espera.
  await procesarEvento(texto("m1", `${PRIMERA_LINEA_PEDIDO}\n\n1x Algo`), m.deps);
  assert.deepEqual(m.enviados, []);
  // El chat sí queda con Byron, para que lo vea en /admin/bot.
  assert.equal((await m.almacen.leerChat(NUM))?.dueno, "byron");
});

test("pausa puesta mientras se genera: no se envía ni la respuesta ni la frase", async () => {
  const traspaso: ResultadoTurno = {
    tipo: "traspaso",
    motivo: "Pidió una persona",
    pidioPersona: true,
  };
  for (const [resultado, dueno] of [
    [respuestaTexto(), "bot"],
    [traspaso, "byron"],
  ] as const) {
    const m = montar();
    m.alResponder(async () => {
      await m.almacen.ponerPausa(true);
      return resultado;
    });
    await procesarEvento(texto("m1", "hola"), m.deps);
    assert.deepEqual(m.enviados, [], resultado.tipo);
    assert.equal((await m.almacen.leerChat(NUM))?.dueno, dueno, resultado.tipo);
  }
});

test("número fuera de la lista de prueba: ni envío ni historial", async () => {
  const m = montar({ entorno: { ...entorno, numerosPrueba: ["50211112222"] } });
  await procesarEvento(texto("m1", "hola"), m.deps);
  assert.equal(m.enviados.length, 0);
  assert.equal(m.turnos.length, 0);
  assert.deepEqual(await m.almacen.leerHistorial(NUM), []);
  assert.equal(await m.almacen.leerChat(NUM), null);
  // Tampoco lo marca como visto: si entra a la lista, se procesa.
  assert.equal(await m.almacen.marcarVisto("m1"), true);
});

test("la respuesta 51 del día: envía la frase de espera", async () => {
  const m = montar();
  await m.almacen.guardarChat(NUM, estado({ respuestasHoy: TOPE_DIARIO }), Date.now());
  await procesarEvento(texto("m1", "hola"), m.deps);
  assert.equal(m.turnos.length, 0);
  assert.deepEqual(
    m.enviados.map((e) => e.texto),
    [FRASE_ESPERA],
  );
  const e = await m.almacen.leerChat(NUM);
  assert.equal(e?.dueno, "byron");
  assert.equal(e?.motivo, MOTIVO_TOPE);
});

test("el tope también se respeta entre vueltas del mismo candado", async () => {
  const m = montar();
  await m.almacen.guardarChat(NUM, estado({ respuestasHoy: TOPE_DIARIO - 1 }), Date.now());
  let primera = true;
  m.alResponder(async () => {
    if (primera) {
      primera = false;
      await procesarEvento(texto("m2", "otra"), m.deps);
    }
    return respuestaTexto("r");
  });
  await procesarEvento(texto("m1", "hola"), m.deps);
  assert.equal(m.turnos.length, 1);
  assert.deepEqual(
    m.enviados.map((e) => e.texto),
    ["r", FRASE_ESPERA],
  );
  assert.equal((await m.almacen.leerChat(NUM))?.dueno, "byron");
});

test("traspaso del turno: pasa a Byron y envía la frase de espera", async () => {
  const m = montar();
  m.alResponder(async () => ({
    tipo: "traspaso",
    motivo: "Quiere cerrar el pedido",
    pidioPersona: false,
  }));
  await procesarEvento(texto("m1", "lo quiero"), m.deps);
  assert.deepEqual(
    m.enviados.map((e) => e.texto),
    [FRASE_ESPERA],
  );
  const e = await m.almacen.leerChat(NUM);
  assert.equal(e?.dueno, "byron");
  assert.equal(e?.motivo, "Quiere cerrar el pedido");
  assert.equal((await m.almacen.leerHistorial(NUM)).at(-1)?.texto, FRASE_ESPERA);
});

test("el cliente pidió una persona: la frase de traspaso", async () => {
  const m = montar();
  m.alResponder(async () => ({ tipo: "traspaso", motivo: "Pide persona", pidioPersona: true }));
  await procesarEvento(texto("m1", "quiero hablar con alguien"), m.deps);
  assert.deepEqual(
    m.enviados.map((e) => e.texto),
    [FRASE_TRASPASO],
  );
});

test("traspaso con mensaje: el cliente recibe ese mensaje y no la frase fija", async () => {
  const m = montar();
  const mensaje = "Según nuestra documentación… permítame consultarle a nuestro instalador.";
  m.alResponder(async () => ({
    tipo: "traspaso",
    motivo: "Confirmar",
    pidioPersona: false,
    mensaje,
  }));
  await procesarEvento(texto("m1", "¿le queda?"), m.deps);
  assert.deepEqual(
    m.enviados.map((e) => e.texto),
    [mensaje],
  );
  assert.equal((await m.almacen.leerChat(NUM))?.dueno, "byron");
});

test("la foto que pidió el bot: frase de espera una vez, sin turno; sin pedirla, silencio", async () => {
  const foto = (id: string) =>
    ({ tipo: "no_texto", id, numero: NUM, clase: "imagen", ts: AHORA.getTime() }) as const;
  const m = montar();
  m.alResponder(async () => respuestaTexto("¿Nos puede mandar una fotografía del tablero?"));
  await procesarEvento(texto("m1", "Es un Corolla 2012"), m.deps);
  await procesarEvento(foto("f1"), m.deps);
  await procesarEvento(foto("f2"), m.deps);
  assert.equal(m.turnos.length, 1);
  assert.deepEqual(
    m.enviados.map((e) => e.texto),
    ["¿Nos puede mandar una fotografía del tablero?", FRASE_ESPERA],
  );
  assert.equal((await m.almacen.leerChat(NUM))?.motivo, MOTIVO_FOTO_PEDIDA);

  const sin = montar();
  await procesarEvento(foto("f3"), sin.deps);
  assert.equal(sin.enviados.length, 0);
  assert.equal((await sin.almacen.leerChat(NUM))?.motivo, "Mandó una foto");
});

test("traspaso_silencioso: nada enviado; chat con Byron; una línea al log sin el texto", async () => {
  const m = montar();
  const log = mock.method(console, "error", () => {});
  try {
    m.alResponder(async () => ({
      tipo: "traspaso_silencioso",
      motivo: "El bot no pudo responder",
      causa: "error_api",
      status: 529,
      descartada: { texto: "Llega mañana", porque: "Promesa" },
    }));
    await procesarEvento(texto("m1", "mensaje privado del cliente"), m.deps);
    assert.equal(m.enviados.length, 0);
    const e = await m.almacen.leerChat(NUM);
    assert.equal(e?.dueno, "byron");
    assert.equal(e?.motivo, "El bot no pudo responder");
    assert.deepEqual(e?.descartada, { texto: "Llega mañana", porque: "Promesa" });
    const lineas = log.mock.calls.map((c) => c.arguments.join(" "));
    assert.ok(lineas.some((l) => l.includes("error_api")));
    assert.ok(lineas.every((l) => !l.includes("mensaje privado") && !l.includes(NUM)));
  } finally {
    log.mock.restore();
  }
});

test("el turno siguiente recibe en preciosPrevios los precios del anterior", async () => {
  const m = montar();
  m.alResponder(async (p) =>
    p.historial.length === 1
      ? {
          tipo: "texto",
          texto: "Cuesta Q 2,450.00",
          precios: { productos: [245000], otros: [40834] },
        }
      : respuestaTexto(),
  );
  await procesarEvento(texto("m1", "precio del SQ12"), m.deps);
  await procesarEvento(texto("m2", "gracias"), m.deps);
  assert.deepEqual(m.turnos[0].preciosPrevios, { productos: [], otros: [] });
  assert.deepEqual(m.turnos[1].preciosPrevios, { productos: [245000], otros: [40834] });
});

test("la config del turno sale del almacén, o del entorno si no hay", async () => {
  const m = montar();
  await procesarEvento(texto("m1", "hola"), m.deps);
  assert.equal(m.turnos[0].config.modelo, "claude-sonnet-5-5");
  await m.almacen.guardarConfig({ modelo: "claude-haiku-5-5", esfuerzo: "medium" });
  await procesarEvento(texto("m2", "otra"), m.deps);
  assert.deepEqual(m.turnos[1].config, { modelo: "claude-haiku-5-5", esfuerzo: "medium" });
});

test("error al enviar: se registra, pasa a Byron y suelta el candado", async () => {
  const log = mock.method(console, "error", () => {});
  try {
    let fallar = true;
    const enviados: string[] = [];
    const m = montar({
      enviar: async (_n, t) => {
        if (fallar) throw new Error("Zernio respondió 500");
        enviados.push(t);
        return "wamid.x";
      },
    });
    await procesarEvento(texto("m1", "hola"), m.deps);
    assert.equal(m.turnos.length, 1);
    assert.ok(log.mock.calls.length >= 1);
    assert.ok(log.mock.calls.every((c) => !c.arguments.join(" ").includes(NUM)));
    const chat = await m.almacen.leerChat(NUM);
    assert.equal(chat?.dueno, "byron", "sale en /admin/bot");
    assert.equal(chat?.motivo, MOTIVO_ENVIO_FALLIDO);
    fallar = false;
    await m.almacen.guardarChat(NUM, { ...chat, dueno: "bot", motivo: null });
    await procesarEvento(texto("m2", "¿sigue ahí?"), m.deps);
    assert.equal(m.turnos.length, 2, "el candado quedó libre");
    assert.equal(enviados.length, 1);
  } finally {
    log.mock.restore();
  }
});

test("un envío sin confirmar se guarda como dado y pasa a Byron: no se contesta dos veces", async () => {
  const log = mock.method(console, "error", () => {});
  try {
    const m = montar({
      enviar: async () => {
        throw Object.assign(new Error("sin confirmar"), { name: "envio_incierto" });
      },
    });
    await procesarEvento(texto("m1", "precio del X?"), m.deps);
    const historial = await m.almacen.leerHistorial(NUM);
    assert.deepEqual(
      historial.map((h) => [h.autor, h.respondida ?? false]),
      [
        ["cliente", true],
        ["bot", false],
      ],
    );
    const chat = await m.almacen.leerChat(NUM);
    assert.equal(chat?.dueno, "byron");
    assert.equal(chat?.motivo, MOTIVO_ENVIO_INCIERTO);
    await procesarEvento(texto("m2", "gracias"), m.deps);
    assert.equal(m.turnos.length, 1);
  } finally {
    log.mock.restore();
  }
});

test("tres textos a la vez (Promise.all): el historial guarda los tres, un turno los ve y un envío", async () => {
  const m = montar();
  await Promise.all([
    procesarEvento(texto("m1", "hola"), m.deps),
    procesarEvento(texto("m2", "busco un subwoofer"), m.deps),
    procesarEvento(texto("m3", "de 12 pulgadas"), m.deps),
  ]);
  const clientes = (await m.almacen.leerHistorial(NUM)).filter((h) => h.autor === "cliente");
  assert.deepEqual(clientes.map((h) => h.texto).sort(), [
    "busco un subwoofer",
    "de 12 pulgadas",
    "hola",
  ]);
  assert.ok(clientes.every((h) => h.respondida));
  assert.equal(m.turnos.length, 1);
  assert.equal(m.turnos[0].historial.filter((h) => h.autor === "cliente").length, 3);
  assert.equal(m.enviados.length, 1);
});

test("un texto y el eco de Byron a la vez: el historial guarda los dos, el chat es de Byron y no se envía nada", async () => {
  for (const orden of ["texto primero", "eco primero"]) {
    const m = montar();
    const eventos = [
      procesarEvento.bind(null, texto("m1", "hola")),
      procesarEvento.bind(null, {
        tipo: "eco",
        id: "e1",
        numero: NUM,
        texto: "Yo le atiendo",
        ts: AHORA.getTime(),
      }),
    ];
    if (orden === "eco primero") eventos.reverse();
    await Promise.all(eventos.map((f) => f(m.deps)));
    const hist = await m.almacen.leerHistorial(NUM);
    assert.deepEqual(hist.map((h) => h.autor).sort(), ["byron", "cliente"], orden);
    assert.equal((await m.almacen.leerChat(NUM))?.dueno, "byron", orden);
    assert.equal(m.enviados.length, 0, orden);
  }
});

test("un eco que llega durante el envío: lo de después del envío no devuelve el chat al bot", async () => {
  const m = montar({
    enviar: async ({ numero }) => {
      await procesarEvento(
        { tipo: "eco", id: "e1", numero, texto: "Yo sigo", ts: AHORA.getTime() },
        m.deps,
      );
      return "wamid.bot1";
    },
  });
  await procesarEvento(texto("m1", "hola"), m.deps);
  const e = await m.almacen.leerChat(NUM);
  assert.equal(e?.dueno, "byron");
  const hist = await m.almacen.leerHistorial(NUM);
  // La respuesta del bot ya iba saliendo cuando Byron escribió: queda antes.
  assert.deepEqual(
    hist.map((h) => [h.autor, h.texto]),
    [
      ["cliente", "hola"],
      ["bot", "Con gusto le ayudo."],
      ["byron", "Yo sigo"],
    ],
  );
});

test("sin el candado de escritura en ~8 s (más que su vida): se abandona el evento sin escribir y queda una línea al log", async () => {
  const log = mock.method(console, "error", () => {});
  try {
    let esperado = 0;
    const m = montar({
      esperar: async (ms) => {
        esperado += ms;
      },
    });
    // Otra invocación tiene el candado de escritura y no lo suelta.
    const otra = m.deps.almacen;
    assert.equal(await otra.tomarCandado(`${NUM}:escritura`, 60_000), true);
    await procesarEvento(texto("m1", "mensaje privado"), m.deps);
    assert.deepEqual(await m.almacen.leerHistorial(NUM), []);
    assert.equal(await m.almacen.leerChat(NUM), null);
    assert.equal(m.turnos.length, 0);
    // Esperó más que la vida del candado: uno que quedó tomado por una
    // invocación caída habría vencido antes de rendirse.
    assert.ok(esperado >= 8000, `esperó ${esperado} ms`);
    assert.ok(esperado > ESCRITURA_MS);
    const lineas = log.mock.calls.map((c) => c.arguments.join(" "));
    assert.equal(lineas.length, 1);
    assert.ok(lineas[0].includes("5555"));
    assert.ok(!lineas[0].includes(NUM) && !lineas[0].includes("mensaje privado"));
  } finally {
    log.mock.restore();
  }
});

test("MAX_VUELTAS agotado con mensajes pendientes: una línea al log y el chat pasa a Byron", async () => {
  const log = mock.method(console, "error", () => {});
  try {
    const m = montar();
    let n = 0;
    m.alResponder(async () => {
      n += 1;
      await procesarEvento(texto(`extra${n}`, `mensaje ${n}`), m.deps);
      return respuestaTexto(`r${n}`);
    });
    await procesarEvento(texto("m1", "hola"), m.deps);
    assert.equal(m.turnos.length, MAX_VUELTAS);
    const chat = await m.almacen.leerChat(NUM);
    assert.equal(chat?.dueno, "byron");
    assert.equal(chat?.motivo, MOTIVO_SIN_VUELTAS);
    assert.equal(m.enviados.at(-1)?.texto, FRASE_ESPERA);
    const lineas = log.mock.calls.map((c) => c.arguments.join(" "));
    assert.equal(lineas.length, 1);
    assert.match(lineas[0], /pendientes=1/);
    assert.ok(!lineas[0].includes(NUM) && !lineas[0].includes("mensaje"));
  } finally {
    log.mock.restore();
  }
});

const DIA = 24 * 60 * 60 * 1000;

test("el eco del envío del bot que llega ANTES de que Zernio responda no pasa el chat a Byron", async () => {
  const m = montar({
    enviar: async ({ numero }, t) => {
      // Zernio manda el eco (otro webhook) antes de devolver el id del envío.
      await procesarEvento(
        { tipo: "eco", id: "wamid.eco1", numero, texto: t, ts: AHORA.getTime() },
        m.deps,
      );
      m.enviados.push({ numero, texto: t });
      return "wamid.eco1";
    },
  });
  await procesarEvento(texto("m1", "hola"), m.deps);
  assert.deepEqual(
    m.enviados.map((e) => e.texto),
    ["Con gusto le ayudo."],
  );
  const e = await m.almacen.leerChat(NUM);
  assert.equal(e?.dueno, "bot");
  assert.equal(e?.respuestasHoy, 1);
  assert.deepEqual(
    (await m.almacen.leerHistorial(NUM)).map((h) => [h.autor, h.texto]),
    [
      ["cliente", "hola"],
      ["bot", "Con gusto le ayudo."],
    ],
  );
});

test("el eco de la frase de espera no se guarda como mensaje de Byron ni cambia el motivo", async () => {
  let n = 0;
  const m = montar({
    enviar: async ({ numero }, t) => {
      n += 1;
      await procesarEvento(
        { tipo: "eco", id: `wamid.eco${n}`, numero, texto: `  ${t}\n`, ts: AHORA.getTime() },
        m.deps,
      );
      m.enviados.push({ numero, texto: t });
      return `wamid.eco${n}`;
    },
  });
  m.alResponder(async () => ({
    tipo: "traspaso",
    motivo: "Quiere cerrar el pedido",
    pidioPersona: false,
  }));
  await procesarEvento(texto("m1", "lo quiero"), m.deps);
  assert.deepEqual(
    m.enviados.map((e) => e.texto),
    [FRASE_ESPERA],
  );
  const e = await m.almacen.leerChat(NUM);
  assert.equal(e?.dueno, "byron");
  assert.equal(e?.motivo, "Quiere cerrar el pedido");
  assert.deepEqual(
    (await m.almacen.leerHistorial(NUM)).map((h) => h.autor),
    ["cliente", "bot"],
  );
});

test("el eco de Byron con otro texto durante el envío sí le pasa el chat", async () => {
  const m = montar({
    enviar: async ({ numero }, t) => {
      await procesarEvento(
        { tipo: "eco", id: "e-byron", numero, texto: "Yo le atiendo", ts: AHORA.getTime() },
        m.deps,
      );
      m.enviados.push({ numero, texto: t });
      return "wamid.bot1";
    },
  });
  await procesarEvento(texto("m1", "hola"), m.deps);
  const e = await m.almacen.leerChat(NUM);
  assert.equal(e?.dueno, "byron");
  assert.equal(e?.motivo, "Byron escribió en el chat");
  assert.ok((await m.almacen.leerHistorial(NUM)).some((h) => h.autor === "byron"));
});

test("cada envío del bot descuenta un solo eco: Byron repitiendo el mismo texto sí toma el chat", async () => {
  const m = montar();
  await procesarEvento(texto("m1", "hola"), m.deps);
  const eco = (id: string): EventoWhatsApp => ({
    tipo: "eco",
    id,
    numero: NUM,
    texto: "Con gusto le ayudo.",
    ts: AHORA.getTime(),
  });
  await procesarEvento(eco("wamid.eco-a"), m.deps);
  assert.equal((await m.almacen.leerChat(NUM))?.dueno, "bot");
  await procesarEvento(eco("wamid.eco-b"), m.deps);
  assert.equal((await m.almacen.leerChat(NUM))?.dueno, "byron");
});

test("un mensaje de hace más de 24 horas se guarda pero no se contesta", async () => {
  const m = montar();
  const viejo = AHORA.getTime() - DIA - 1;
  await procesarEvento({ tipo: "texto", id: "m1", numero: NUM, texto: "hola", ts: viejo }, m.deps);
  assert.equal(m.turnos.length, 0);
  assert.equal(m.enviados.length, 0);
  assert.deepEqual(
    (await m.almacen.leerHistorial(NUM)).map((h) => [h.autor, h.texto]),
    [["cliente", "hola"]],
  );
  assert.equal((await m.almacen.leerChat(NUM))?.dueno, "bot");
});

test("un pedido del carrito de hace más de 24 horas pasa a Byron sin enviar la frase", async () => {
  const m = montar();
  await procesarEvento(
    {
      tipo: "texto",
      id: "m1",
      numero: NUM,
      texto: `${PRIMERA_LINEA_PEDIDO}\n\n1x Algo — Q 10.00\nRef: SNR-A7K2M`,
      ts: AHORA.getTime() - 2 * DIA,
    },
    m.deps,
  );
  assert.equal(m.enviados.length, 0);
  assert.equal((await m.almacen.leerChat(NUM))?.dueno, "byron");
});

test("un ts en el futuro no alarga la vida del chat ni del historial", async () => {
  const t0 = AHORA.getTime();
  let reloj = t0;
  const m = montar({ ahora: () => new Date(reloj) }, () => reloj);
  const futuro = t0 + 10 * DIA;
  await procesarEvento({ tipo: "eco", id: "e-foto", numero: NUM, texto: null, ts: futuro }, m.deps);
  reloj = t0 + 30 * DIA - 1;
  assert.equal((await m.almacen.leerChat(NUM))?.dueno, "byron");
  reloj = t0 + 30 * DIA;
  assert.equal(await m.almacen.leerChat(NUM), null);

  reloj = t0;
  const m2 = montar({ ahora: () => new Date(reloj) }, () => reloj);
  await procesarEvento(
    { tipo: "texto", id: "m1", numero: NUM, texto: "hola", ts: futuro },
    m2.deps,
  );
  assert.equal(m2.enviados.length, 1);
  reloj = t0 + 30 * DIA;
  assert.equal(await m2.almacen.leerChat(NUM), null);
  assert.deepEqual(await m2.almacen.leerHistorial(NUM), []);
});

const BSUID = "GT.13491208655302741918";

test("cliente sin número visible: el bot le contesta a su BSUID", async () => {
  const m = montar();
  await procesarEvento(texto("m1", "hola", BSUID), m.deps);
  assert.deepEqual(m.enviados, [{ numero: BSUID, texto: "Con gusto le ayudo." }]);
});

test("el número aparece después: sigue el mismo chat, y si es de Byron el bot calla", async () => {
  const m = montar();
  const ts = AHORA.getTime();
  await procesarEvento(texto("m1", "hola", BSUID), m.deps);
  await procesarEvento({ tipo: "eco", id: "e1", numero: BSUID, texto: "Yo sigo", ts }, m.deps);
  await procesarEvento({ ...texto("m2", "¿y el precio?"), bsuid: BSUID }, m.deps);
  assert.equal(m.enviados.length, 1);
  assert.equal(await m.almacen.leerChat(NUM), null);
  assert.equal((await m.almacen.leerHistorial(BSUID)).at(-1)?.texto, "¿y el precio?");
});

test("con número y BSUID, sin chat anterior del BSUID: el chat es el del número", async () => {
  const m = montar();
  await procesarEvento({ ...texto("m1", "hola"), bsuid: BSUID }, m.deps);
  assert.equal(m.enviados[0].numero, NUM);
  assert.equal(await m.almacen.leerChat(BSUID), null);
});

test("con lista de prueba, un cliente sin número visible queda fuera", async () => {
  const m = montar({ entorno: { ...entorno, numerosPrueba: ["13491208655302741918"] } });
  await procesarEvento(texto("m1", "hola", BSUID), m.deps);
  assert.equal(m.enviados.length, 0);
  assert.equal(await m.almacen.leerChat(BSUID), null);
});

test("un mensaje con conversacion la guarda en el resumen del chat", async () => {
  const m = montar();
  await procesarEvento({ ...texto("m1", "hola"), conversacion: "conv1" }, m.deps);
  assert.equal((await m.almacen.leerChat(NUM))?.conversacion, "conv1");
});

test("la respuesta del bot se envía con la conversación del evento", async () => {
  const m = montar();
  await procesarEvento({ ...texto("m1", "hola"), conversacion: "conv1" }, m.deps);
  assert.deepEqual(m.destinos, [{ numero: NUM, conversacion: "conv1" }]);
});

test("la frase de espera usa la conversación guardada aunque el evento no la traiga", async () => {
  const m = montar();
  await m.almacen.guardarChat(NUM, estado({ conversacion: "conv1" }), AHORA.getTime());
  // Un pedido del carrito pasa el chat a Byron y manda la frase de espera.
  await procesarEvento(texto("m1", `${PRIMERA_LINEA_PEDIDO}\n\n1x Algo — Q 10.00`), m.deps);
  assert.deepEqual(
    m.enviados.map((e) => e.texto),
    [FRASE_ESPERA],
  );
  assert.deepEqual(m.destinos, [{ numero: NUM, conversacion: "conv1" }]);
});

test("una conversación nueva reemplaza a la guardada", async () => {
  const m = montar();
  await m.almacen.guardarChat(NUM, estado({ conversacion: "conv1" }), AHORA.getTime());
  await procesarEvento({ ...texto("m1", "hola"), conversacion: "conv2" }, m.deps);
  assert.equal((await m.almacen.leerChat(NUM))?.conversacion, "conv2");
  assert.deepEqual(m.destinos, [{ numero: NUM, conversacion: "conv2" }]);
});

test("el eco también guarda la conversación", async () => {
  const m = montar();
  await procesarEvento(
    {
      tipo: "eco",
      id: "e1",
      numero: NUM,
      texto: "Yo le atiendo",
      ts: AHORA.getTime(),
      conversacion: "conv1",
    },
    m.deps,
  );
  const e = await m.almacen.leerChat(NUM);
  assert.equal(e?.dueno, "byron");
  assert.equal(e?.conversacion, "conv1");
});

test("un BSUID sin conversación guardada no rompe el procesamiento", async () => {
  const log = mock.method(console, "error", () => {});
  try {
    const m = montar({
      enviar: async () => {
        const error = new Error("un BSUID necesita la conversación");
        error.name = "sin_conversacion";
        throw error;
      },
    });
    await procesarEvento(texto("m1", "hola", BSUID), m.deps);
    assert.equal(m.turnos.length, 1);
    assert.ok(log.mock.calls.length >= 1);
    assert.ok(log.mock.calls.every((c) => !c.arguments.join(" ").includes(BSUID)));
    // El candado quedó libre y el mensaje del cliente, guardado.
    assert.equal((await m.almacen.leerHistorial(BSUID))[0]?.texto, "hola");
    assert.equal(await m.almacen.tomarCandado(BSUID, 1000), true);
  } finally {
    log.mock.restore();
  }
});

test("un mensaje de Byron de antes de «Devolver al bot» que llega tarde no le quita el chat", async () => {
  const m = montar();
  const t = AHORA.getTime();
  const eco = (id: string, ts: number): EventoWhatsApp => ({
    tipo: "eco",
    id,
    numero: NUM,
    texto: `de Byron ${id}`,
    ts,
  });
  await procesarEvento({ ...texto("m1", "hola"), ts: t - 60_000 }, m.deps);
  await procesarEvento(eco("e1", t - 50_000), m.deps);
  assert.equal(await devolverChat(m.almacen, NUM, new Date(t - 30_000), tic), "devuelto");
  await procesarEvento({ ...texto("m2", "¿y el precio?"), ts: t - 20_000 }, m.deps);

  await procesarEvento(eco("e2", t - 40_000), m.deps);
  assert.equal((await m.almacen.leerChat(NUM))?.dueno, "bot");
  // Queda en su hora, antes de lo que el cliente escribió después.
  const textos = (await m.almacen.leerHistorial(NUM)).map((h) => h.texto);
  assert.ok(textos.indexOf("de Byron e2") < textos.indexOf("¿y el precio?"), textos.join(" | "));

  await procesarEvento(eco("e3", t - 10_000), m.deps);
  assert.equal((await m.almacen.leerChat(NUM))?.dueno, "byron");
});
