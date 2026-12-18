// El turno con Claude contra un cliente FALSO: devuelve respuestas guionadas y
// guarda cada petición. Sin red ni clave de la API. Las herramientas sí corren
// contra el catálogo real, como herramientas.test.ts.
import test from "node:test";
import assert from "node:assert/strict";

import { formatQ } from "../format/precio.ts";
import {
  COMO_PEDIR,
  CUOTAS,
  ENVIOS,
  GARANTIA_ALCANCE,
  GARANTIA_ANULA,
  INSTALACION_PROCESO,
} from "../politicas.ts";
import { responderTurno, type ClienteClaude, type PreciosDelChat } from "./agente.ts";
import type { EntradaHistorial } from "./almacen.ts";
import { cargarContextoBot } from "./catalogo.ts";
import type { ConfigBot } from "./config.ts";
import { ejecutarHerramienta, HERRAMIENTAS } from "./herramientas.ts";
import { datosNegocio, instruccionesBot, type DatosNegocio } from "./instrucciones.ts";

const ctx = await cargarContextoBot();

const NEGOCIO: DatosNegocio = {
  horario: "Lunes a viernes de 9:00 a 18:00; sábado de 9:00 a 13:00",
  direccion: "5a Avenida 10-20, Zona 10, Ciudad de Guatemala",
  mapa: "https://maps.app.goo.gl/ejemplo",
  telefono: "+502 1234 5678",
  sitio: "https://sonoro.gt/",
};

const SONNET: ConfigBot = { modelo: "claude-sonnet-5-5", esfuerzo: "low" };
const HAIKU: ConfigBot = { modelo: "claude-haiku-5-5", esfuerzo: "medium" };
const AHORA = new Date("2026-12-17T20:30:00Z"); // 14:30 en Guatemala
const SIN_PRECIOS: PreciosDelChat = { productos: [], otros: [] };

type Respuesta = { stop_reason: string; content: unknown[] } | Error;
type Bloque = { type: string; [k: string]: unknown };
interface Mensaje {
  role: string;
  content: unknown;
}
interface Peticion {
  model: string;
  messages: Mensaje[];
  tools: { name: string }[];
  [k: string]: unknown;
}
/** El mensaje `i` de la petición (negativo: desde el final). */
const msj = (p: Peticion, i: number): Mensaje => {
  const m = p.messages.at(i);
  assert.ok(m, `no hay mensaje ${i}`);
  return m;
};
const bloques = (m: Mensaje): Bloque[] => {
  assert.ok(Array.isArray(m.content));
  return m.content as Bloque[];
};

function clienteFalso(respuestas: Respuesta[]) {
  const peticiones: Peticion[] = [];
  const cliente = {
    beta: {
      messages: {
        create: async (params: Peticion) => {
          peticiones.push(structuredClone(params));
          const r = respuestas.shift();
          if (!r) throw new Error("El guion se quedó sin respuestas");
          if (r instanceof Error) throw r;
          return { id: "msg_falso", type: "message", role: "assistant", ...r };
        },
      },
    },
  } as unknown as ClienteClaude;
  return { cliente, peticiones };
}

const texto = (t: string): Respuesta => ({
  stop_reason: "end_turn",
  content: [
    { type: "thinking", thinking: "", signature: "firma" },
    { type: "text", text: t },
  ],
});

const herramienta = (...usos: { id: string; name: string; input: unknown }[]): Respuesta => ({
  stop_reason: "tool_use",
  content: [
    { type: "thinking", thinking: "", signature: "firma-herramienta" },
    ...usos.map((u) => ({ type: "tool_use", ...u })),
  ],
});

const cliente1: EntradaHistorial[] = [
  { autor: "cliente", texto: "Hola, ¿tienen subwoofers de 12?", ts: 1 },
];

function turno(cliente: ClienteClaude, extra: Partial<Parameters<typeof responderTurno>[0]> = {}) {
  return responderTurno({
    historial: cliente1,
    config: SONNET,
    ctx,
    negocio: NEGOCIO,
    preciosPrevios: SIN_PRECIOS,
    ahora: AHORA,
    cliente,
    ...extra,
  });
}

test("texto directo: modelo, esfuerzo y respaldo del servidor con Sonnet", async () => {
  const { cliente, peticiones } = clienteFalso([texto("Con gusto. ¿Para qué vehículo?")]);
  const r = await turno(cliente);
  assert.deepEqual(r, {
    tipo: "texto",
    texto: "Con gusto. ¿Para qué vehículo?",
    precios: { productos: [], otros: [] },
  });
  assert.equal(peticiones.length, 1);
  const p = peticiones[0];
  assert.equal(p.model, "claude-sonnet-5-5");
  assert.deepEqual(p.output_config, { effort: "low" });
  assert.equal(p.max_tokens, 4000);
  assert.equal(p.fallbacks, "default");
  assert.deepEqual(p.betas, ["server-side-fallback-2026-07-01"]);
  assert.deepEqual(
    p.tools.map((t) => t.name),
    HERRAMIENTAS.map((t) => t.name),
  );
  for (const prohibido of ["thinking", "temperature", "top_p", "top_k", "tool_choice"]) {
    assert.equal(prohibido in p, false, prohibido);
  }
});

test("con Haiku no hay respaldo del servidor y el esfuerzo es el de la config", async () => {
  const { cliente, peticiones } = clienteFalso([texto("Buenas tardes.")]);
  await turno(cliente, { config: HAIKU });
  const p = peticiones[0];
  assert.equal(p.model, "claude-haiku-5-5");
  assert.deepEqual(p.output_config, { effort: "medium" });
  assert.equal("fallbacks" in p, false);
  assert.equal("betas" in p, false);
});

test("las instrucciones van con cache_control y la hora después del último mensaje del cliente", async () => {
  const { cliente, peticiones } = clienteFalso([texto("Buenas tardes.")]);
  await turno(cliente);
  const p = peticiones[0];
  assert.deepEqual(p.system, [
    { type: "text", text: instruccionesBot(NEGOCIO), cache_control: { type: "ephemeral" } },
  ]);
  const roles = p.messages.map((m) => m.role);
  assert.deepEqual(roles, ["user", "system"]);
  const hora = msj(p, 1).content as string;
  assert.match(hora, /2026/);
  assert.match(hora, /14:30/);
  assert.match(hora, /diciembre/);
  assert.match(hora, /jueves/);
});

test("historial: Byron con prefijo, consecutivos juntos, sin asistente al inicio", async () => {
  const historial: EntradaHistorial[] = [
    { autor: "bot", texto: "Mensaje viejo del bot", ts: 1 },
    { autor: "cliente", texto: "Hola", ts: 2 },
    { autor: "cliente", texto: "¿Tienen bocinas?", ts: 3 },
    { autor: "bot", texto: "Sí. ¿Qué medida?", ts: 4 },
    { autor: "byron", texto: "Le paso el catálogo", ts: 5 },
    { autor: "cliente", texto: "6.5 por favor", ts: 6 },
  ];
  const { cliente, peticiones } = clienteFalso([texto("Con gusto.")]);
  await turno(cliente, { historial });
  const m = peticiones[0].messages;
  assert.deepEqual(m.slice(0, 3), [
    { role: "user", content: "Hola\n\n¿Tienen bocinas?" },
    { role: "assistant", content: "Sí. ¿Qué medida?" },
    {
      role: "user",
      content: "[Escrito por Byron desde la app] Le paso el catálogo\n\n6.5 por favor",
    },
  ]);
  assert.equal(m[3]?.role, "system");
  assert.equal(m.length, 4);
});

test("herramienta y luego texto con el precio que devolvió → texto, y precios lo incluye", async () => {
  const input = {
    consulta: "subwoofer 12 pulgadas",
    categoria: null,
    marca: null,
    uso: null,
    precio_max_q: null,
    solo_disponibles: null,
  };
  const ejec = await ejecutarHerramienta("buscar_productos", input, ctx);
  assert.ok(ejec.preciosProducto.length > 0);
  const precio = ejec.preciosProducto[0];

  const { cliente, peticiones } = clienteFalso([
    herramienta({ id: "tu_1", name: "buscar_productos", input }),
    texto(`Tenemos uno en ${formatQ(precio)}. ¿Le interesa?`),
  ]);
  const r = await turno(cliente);
  assert.equal(r.tipo, "texto");
  assert.ok(r.tipo === "texto" && r.precios.productos.includes(precio));
  assert.equal(peticiones.length, 2);

  // La segunda petición repite el contenido del asistente TAL CUAL (con su
  // bloque de razonamiento) y devuelve el resultado de la herramienta.
  const p = peticiones[1];
  assert.equal(msj(p, -2).role, "assistant");
  assert.equal(bloques(msj(p, -2))[0]?.type, "thinking");
  assert.equal(bloques(msj(p, -2))[0]?.signature, "firma-herramienta");
  assert.equal(msj(p, -1).role, "user");
  assert.deepEqual(msj(p, -1).content, [
    { type: "tool_result", tool_use_id: "tu_1", content: ejec.resultado },
  ]);
});

test("varias herramientas en una ronda → todos los tool_result en un solo mensaje", async () => {
  const { cliente, peticiones } = clienteFalso([
    herramienta(
      { id: "a", name: "listar_marcas", input: { categoria: null } },
      { id: "b", name: "listar_marcas", input: { categoria: "Subwoofers" } },
      { id: "c", name: "no_existe", input: {} },
    ),
    texto("Manejamos varias marcas."),
  ]);
  const r = await turno(cliente);
  assert.equal(r.tipo, "texto");
  const ultimo = msj(peticiones[1], -1);
  assert.equal(ultimo.role, "user");
  assert.deepEqual(
    bloques(ultimo).map((b) => [b.type, b.tool_use_id]),
    [
      ["tool_result", "a"],
      ["tool_result", "b"],
      ["tool_result", "c"],
    ],
  );
});

test("precio inventado y luego corregido → texto, con una corrección system al final", async () => {
  const inventado = 123_456;
  const { cliente, peticiones } = clienteFalso([
    texto(`Ese subwoofer cuesta ${formatQ(inventado)}.`),
    texto("Permítame revisar el precio en el catálogo. ¿Qué medida busca?"),
  ]);
  const r = await turno(cliente);
  assert.equal(r.tipo, "texto");
  assert.equal(peticiones.length, 2);
  const ultimo = msj(peticiones[1], -1);
  assert.equal(ultimo.role, "system");
  assert.ok(String(ultimo.content).includes(formatQ(inventado)));
  // La respuesta rechazada no se repite.
  assert.equal(
    peticiones[1].messages.some((m) => m.role === "assistant"),
    false,
  );
});

test("la corrección tras una ronda de herramientas va después de los tool_result", async () => {
  const { cliente, peticiones } = clienteFalso([
    herramienta({ id: "x", name: "listar_marcas", input: { categoria: null } }),
    texto(`Cuesta ${formatQ(999_999)}.`),
    texto("Manejamos varias marcas."),
  ]);
  const r = await turno(cliente);
  assert.equal(r.tipo, "texto");
  const p = peticiones[2];
  assert.equal(msj(p, -1).role, "system");
  assert.equal(msj(p, -2).role, "user");
  assert.equal(bloques(msj(p, -2))[0]?.type, "tool_result");
});

test("dos veces un precio inventado → traspaso silencioso", async () => {
  const { cliente } = clienteFalso([
    texto(`Cuesta ${formatQ(123_456)}.`),
    texto(`Perdón, cuesta ${formatQ(654_321)}.`),
  ]);
  const r = await turno(cliente);
  assert.deepEqual(r, {
    tipo: "traspaso_silencioso",
    motivo: "Respuesta descartada por la revisión",
  });
});

test("repetir un precio de un turno anterior no dispara el reintento", async () => {
  const { cliente, peticiones } = clienteFalso([texto(`Sigue en ${formatQ(245_000)}.`)]);
  const r = await turno(cliente, { preciosPrevios: { productos: [245_000], otros: [] } });
  assert.equal(r.tipo, "texto");
  assert.equal(peticiones.length, 1);
  assert.ok(r.tipo === "texto" && r.precios.productos.includes(245_000));
});

test("el presupuesto que escribió el cliente se puede repetir", async () => {
  const historial: EntradaHistorial[] = [
    { autor: "cliente", texto: "Tengo un presupuesto de Q3,000 para bocinas", ts: 1 },
  ];
  const { cliente, peticiones } = clienteFalso([
    texto(`Con su presupuesto de ${formatQ(300_000)}, ¿qué medida necesita?`),
  ]);
  const r = await turno(cliente, { historial });
  assert.equal(r.tipo, "texto");
  assert.equal(peticiones.length, 1);
});

test("un monto que escribió Byron no cuenta como permitido", async () => {
  const historial: EntradaHistorial[] = [
    { autor: "byron", texto: "Ese le sale en Q 3,000", ts: 1 },
    { autor: "cliente", texto: "¿Y cuánto era?", ts: 2 },
  ];
  const { cliente } = clienteFalso([
    texto(`Eran ${formatQ(300_000)}.`),
    texto(`Eran ${formatQ(300_000)}.`),
  ]);
  const r = await turno(cliente, { historial });
  assert.equal(r.tipo, "traspaso_silencioso");
});

test("pasar_a_byron → traspaso con su motivo, sin más llamadas", async () => {
  const { cliente, peticiones } = clienteFalso([
    herramienta(
      { id: "p", name: "pasar_a_byron", input: { motivo: "Quiere cerrar el pedido" } },
      { id: "q", name: "listar_marcas", input: { categoria: null } },
    ),
  ]);
  const r = await turno(cliente);
  assert.deepEqual(r, { tipo: "traspaso", motivo: "Quiere cerrar el pedido" });
  assert.equal(peticiones.length, 1);
});

test("pasar_a_byron sin motivo útil → motivo por defecto; uno largo se recorta", async () => {
  const sinMotivo = clienteFalso([
    herramienta({ id: "p", name: "pasar_a_byron", input: { motivo: "   " } }),
  ]);
  assert.deepEqual(await turno(sinMotivo.cliente), {
    tipo: "traspaso",
    motivo: "El bot pidió pasar a Byron",
  });
  const largo = clienteFalso([
    herramienta({ id: "p", name: "pasar_a_byron", input: { motivo: "x".repeat(500) } }),
  ]);
  const r = await turno(largo.cliente);
  assert.ok(r.tipo === "traspaso" && r.motivo.length <= 200);
});

test("rechazo del modelo → traspaso silencioso", async () => {
  const { cliente } = clienteFalso([{ stop_reason: "refusal", content: [] }]);
  assert.deepEqual(await turno(cliente), {
    tipo: "traspaso_silencioso",
    motivo: "El bot no pudo responder",
  });
});

test("max_tokens → traspaso silencioso", async () => {
  const { cliente } = clienteFalso([
    { stop_reason: "max_tokens", content: [{ type: "text", text: "Mensaje a med" }] },
  ]);
  assert.deepEqual(await turno(cliente), {
    tipo: "traspaso_silencioso",
    motivo: "El bot no pudo responder",
  });
});

test("error del SDK → traspaso silencioso", async () => {
  const { cliente } = clienteFalso([new Error("529 overloaded")]);
  assert.deepEqual(await turno(cliente), {
    tipo: "traspaso_silencioso",
    motivo: "El bot no pudo responder",
  });
});

test("más de 5 rondas de herramientas → traspaso silencioso", async () => {
  const ronda = () => herramienta({ id: "r", name: "listar_marcas", input: { categoria: null } });
  const { cliente, peticiones } = clienteFalso([
    ronda(),
    ronda(),
    ronda(),
    ronda(),
    ronda(),
    ronda(),
  ]);
  assert.deepEqual(await turno(cliente), {
    tipo: "traspaso_silencioso",
    motivo: "El bot no pudo responder",
  });
  assert.equal(peticiones.length, 6);
});

test("texto vacío → traspaso silencioso", async () => {
  const { cliente } = clienteFalso([{ stop_reason: "end_turn", content: [] }]);
  assert.equal((await turno(cliente)).tipo, "traspaso_silencioso");
});

test("instruccionesBot: determinista, de usted, con las políticas palabra por palabra", () => {
  const a = instruccionesBot(NEGOCIO);
  assert.equal(a, instruccionesBot({ ...NEGOCIO }));
  for (const t of [
    INSTALACION_PROCESO,
    ENVIOS,
    CUOTAS,
    GARANTIA_ALCANCE,
    GARANTIA_ANULA,
    COMO_PEDIR,
  ]) {
    assert.ok(a.includes(t), t);
  }
  assert.match(a, /usted/);
  for (const v of Object.values(NEGOCIO)) assert.ok(a.includes(v as string), String(v));
  // Sin fecha ni hora en el prefijo del caché.
  assert.doesNotMatch(a, /2026|diciembre/);
  // Las reglas de las rulings: marca en su campo, marca no manejada, aproximados.
  assert.match(a, /`marca`/);
  assert.match(a, /marcaNoManejada/);
  assert.match(a, /pasar_a_byron/);
});

test("instruccionesBot sin datos del negocio: dice que no los tiene", () => {
  const sin = instruccionesBot({
    horario: null,
    direccion: null,
    mapa: null,
    telefono: null,
    sitio: "https://sonoro.gt/",
  });
  assert.match(sin, /Horario: no lo tiene/);
  assert.match(sin, /Dirección: no la tiene/);
});

test("datosNegocio lee las variables BUSINESS_*", () => {
  const d = datosNegocio({
    BUSINESS_OPENING_HOURS: "Mo-Fr 09:00-18:00,Sa 09:00-13:00",
    BUSINESS_ADDRESS_STREET: "5a Avenida 10-20, Zona 10",
    BUSINESS_ADDRESS_LOCALITY: "Ciudad de Guatemala",
    BUSINESS_MAP_URL: "https://maps.app.goo.gl/x",
    BUSINESS_PHONE: "+502 1234 5678",
  });
  assert.equal(d.horario, "Lunes a viernes de 9:00 a 18:00; sábado de 9:00 a 13:00");
  assert.equal(d.direccion, "5a Avenida 10-20, Zona 10, Ciudad de Guatemala");
  assert.equal(d.mapa, "https://maps.app.goo.gl/x");
  assert.equal(d.telefono, "+502 1234 5678");
  assert.match(d.sitio, /^https?:\/\//);
  assert.deepEqual(
    { ...datosNegocio({ BUSINESS_PHONE: "" }), sitio: "" },
    { horario: null, direccion: null, mapa: null, telefono: null, sitio: "" },
  );
});
