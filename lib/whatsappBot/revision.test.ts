// La revisión de sentido con un cliente FALSO: qué pide y qué hace con cada
// respuesta posible. Qué tan bien juzga el modelo se mide con `npm run bot:medir`.
import test, { mock } from "node:test";
import assert from "node:assert/strict";

import { DESCUENTO_BOT, GARANTIA_PLAZO } from "../politicas.ts";
import type { ClienteClaude } from "./agente.ts";
import { PLAZO_REVISION_MS, revisarSentido, revisionActiva } from "./revision.ts";

const registro: string[] = [];
mock.method(console, "error", (...args: unknown[]) => {
  registro.push(args.map(String).join(" "));
});

function falso(respuesta: unknown, stop_reason = "end_turn") {
  const llamadas: { params: Record<string, unknown>; opciones: unknown }[] = [];
  const create = async (params: Record<string, unknown>, opciones: unknown) => {
    llamadas.push({ params, opciones });
    if (respuesta instanceof Error) throw respuesta;
    const text = typeof respuesta === "string" ? respuesta : JSON.stringify(respuesta);
    return { stop_reason, content: [{ type: "text", text }] };
  };
  return { cliente: { beta: { messages: { create } } } as unknown as ClienteClaude, llamadas };
}

const TEXTO = "Con gusto. *Se lo llevamos* mañana sin falta.";
const revisar = (cliente: ClienteClaude, texto = TEXTO) =>
  revisarSentido({ texto, mensajeCliente: "¿Cuándo llega?", cliente });

test("sin problemas → null; pide Haiku, el esquema y su plazo, con las políticas", async () => {
  const { cliente, llamadas } = falso({ problemas: [] });
  assert.equal(await revisar(cliente), null);
  const { params, opciones } = llamadas[0];
  assert.equal(params.model, "claude-haiku-5-5");
  assert.deepEqual(opciones, { timeout: PLAZO_REVISION_MS, maxRetries: 0 });
  const formato = (params.output_config as { format: { type: string } }).format;
  assert.equal(formato.type, "json_schema");
  assert.ok(String(params.system).includes(GARANTIA_PLAZO));
  assert.ok(String(params.system).includes(DESCUENTO_BOT));
  const mensaje = JSON.stringify(params.messages);
  assert.ok(mensaje.includes("mañana sin falta") && mensaje.includes("¿Cuándo llega?"));
});

test("un problema → corrección con la cita, aunque la respuesta lleve negrita", async () => {
  const { cliente } = falso({
    problemas: [{ cita: "Se lo llevamos mañana", tipo: "Promesa" }],
  });
  const r = await revisar(cliente);
  assert.match(r ?? "", /«Se lo llevamos mañana»/);
  assert.match(r ?? "", /No prometa/);
});

test("una cita que la respuesta no trae, o un tipo desconocido, no cuenta", async () => {
  for (const problema of [
    { cita: "Le hacemos un descuento", tipo: "descuento" },
    { cita: "", tipo: "promesa" },
    { cita: "Con gusto", tipo: "ortografia" },
    { cita: "Con gusto", tipo: "ninguno" },
  ]) {
    assert.equal(await revisar(falso({ problemas: [problema] }).cliente), null);
  }
});

test("si falla, la respuesta sigue: null y una línea al log sin el texto", async () => {
  for (const { cliente } of [
    falso(new Error("se agotó el plazo")),
    falso("esto no es JSON"),
    falso({ otra: "forma" }),
    falso({ problemas: [{ cita: "Se lo llevamos mañana", tipo: "promesa" }] }, "max_tokens"),
  ]) {
    registro.length = 0;
    assert.equal(await revisar(cliente), null);
    assert.equal(registro.length, 1);
    assert.ok(!registro[0].includes("mañana"));
  }
});

test("revisionActiva: solo «false» la apaga", () => {
  assert.equal(revisionActiva({}), true);
  assert.equal(revisionActiva({ WHATSAPP_BOT_REVISION: "" }), true);
  assert.equal(revisionActiva({ WHATSAPP_BOT_REVISION: "false" }), false);
});

test("monto_sin_moneda sobre un precio que sí lleva «Q» no cuenta", async () => {
  const conQ = { cita: "SRX1244V, Q 995.00", tipo: "monto_sin_moneda" };
  const sinQ = { cita: "se lo dejo en 800", tipo: "monto_sin_moneda" };
  const t = "El SRX1244V, Q 995.00, se lo dejo en 800.";
  assert.equal(await revisar(falso({ problemas: [conQ] }).cliente, t), null);
  assert.match((await revisar(falso({ problemas: [sinQ] }).cliente, t)) ?? "", /formato completo/);
});
