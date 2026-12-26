import test from "node:test";
import assert from "node:assert/strict";

import type { CartItem } from "../cart/types.ts";
import { buildOrderMessage } from "../whatsapp/message.ts";
import {
  MAX_PRECIOS,
  MOTIVO_FOTO_PEDIDA,
  TOPE_DIARIO,
  aplicarEvento,
  contarRespuesta,
  diaGuatemala,
  pasarAByron,
  sumarPrecios,
  type EstadoChat,
} from "./dueno.ts";
import type { EventoWhatsApp } from "./webhook.ts";

const item: CartItem = {
  sku: "SQ12-D2",
  qty: 1,
  unitPriceCents: 245000,
  currency: "GTQ",
  nombreSnapshot: 'Serie SQ 12" D2',
  imagenSnapshot: null,
  addedAt: "2026-12-01T10:00:00.000Z",
};

const AHORA = new Date("2026-12-17T16:00:00Z"); // 10:00 en Guatemala
const HOY = "2026-12-17";
const numero = "50252955555";

const texto = (t: string): EventoWhatsApp => ({ tipo: "texto", id: "m1", numero, texto: t, ts: 1 });
const noTexto = (clase: "audio" | "imagen"): EventoWhatsApp => ({
  tipo: "no_texto",
  id: "m2",
  numero,
  clase,
  ts: 1,
});
const eco: EventoWhatsApp = { tipo: "eco", id: "m3", numero, texto: "Sí, lo tengo", ts: 1 };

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

test("sin estado + texto: el bot contesta", () => {
  const r = aplicarEvento(null, texto("hola"), AHORA);
  assert.equal(r.estado.dueno, "bot");
  assert.equal(r.estado.dia, HOY);
  assert.equal(r.estado.respuestasHoy, 0);
  assert.equal(r.accion, "contestar");
});

test("bot + pedido del carrito: pasa a byron y traspasa", () => {
  const msg = buildOrderMessage({ items: [item], ref: "SNR-A7K2M" });
  const r = aplicarEvento(estado(), texto(msg), AHORA);
  assert.equal(r.estado.dueno, "byron");
  assert.equal(r.estado.motivo, "Pedido del carrito SNR-A7K2M");
  assert.equal(r.estado.desde, AHORA.getTime());
  assert.equal(r.accion, "traspasar");
});

test("bot + no_texto: pasa a byron sin decir nada", () => {
  const a = aplicarEvento(estado(), noTexto("audio"), AHORA);
  assert.equal(a.estado.dueno, "byron");
  assert.equal(a.estado.motivo, "Mandó un audio");
  assert.equal(a.accion, "nada");
  const i = aplicarEvento(estado(), noTexto("imagen"), AHORA);
  assert.equal(i.estado.motivo, "Mandó una foto");
});

test("bot + foto que pidió el bot: pasa a byron con aviso; un audio, sin él", () => {
  const i = aplicarEvento(estado(), noTexto("imagen"), AHORA, true);
  assert.equal(i.estado.dueno, "byron");
  assert.equal(i.estado.motivo, MOTIVO_FOTO_PEDIDA);
  assert.equal(i.accion, "traspasar");
  const a = aplicarEvento(estado(), noTexto("audio"), AHORA, true);
  assert.equal(a.estado.motivo, "Mandó un audio");
  assert.equal(a.accion, "nada");
  // Con Byron, la segunda foto no vuelve a avisar.
  assert.equal(aplicarEvento(i.estado, noTexto("imagen"), AHORA, true).accion, "nada");
});

test("bot + eco: pasa a byron sin decir nada", () => {
  const r = aplicarEvento(estado(), eco, AHORA);
  assert.equal(r.estado.dueno, "byron");
  assert.equal(r.estado.motivo, "Byron escribió en el chat");
  assert.equal(r.accion, "nada");
});

test("bot en el tope del mismo día: traspasa", () => {
  const r = aplicarEvento(estado({ respuestasHoy: TOPE_DIARIO }), texto("hola"), AHORA);
  assert.equal(r.estado.dueno, "byron");
  assert.equal(r.estado.motivo, "Llegó al tope de 50 respuestas del día");
  assert.equal(r.accion, "traspasar");
});

test("el tope de ayer no cuenta: se reinicia por día de Guatemala", () => {
  const r = aplicarEvento(
    estado({ respuestasHoy: TOPE_DIARIO, dia: "2026-12-16" }),
    texto("hola"),
    AHORA,
  );
  assert.equal(r.estado.dueno, "bot");
  assert.equal(r.estado.respuestasHoy, 0);
  assert.equal(r.estado.dia, HOY);
  assert.equal(r.accion, "contestar");
});

test("byron + texto, eco o no_texto: sigue byron y nada", () => {
  const e = estado({ dueno: "byron", motivo: "Pidió hablar con una persona", desde: 5 });
  for (const ev of [texto("hola"), eco, noTexto("audio")]) {
    const r = aplicarEvento(e, ev, AHORA);
    assert.equal(r.estado.dueno, "byron");
    assert.equal(r.estado.motivo, "Pidió hablar con una persona");
    assert.equal(r.estado.desde, 5);
    assert.equal(r.accion, "nada");
  }
});

test("byron + devolver: vuelve al bot sin escribir", () => {
  const e = estado({ dueno: "byron", motivo: "x", desde: 5 });
  const r = aplicarEvento(e, { tipo: "devolver" }, AHORA);
  assert.equal(r.estado.dueno, "bot");
  assert.equal(r.estado.motivo, null);
  assert.equal(r.estado.desde, AHORA.getTime());
  assert.equal(r.accion, "nada");
});

test("devolver un chat que llegó al tope lo deja contestar otra vez el mismo día", () => {
  const e = estado({ dueno: "byron", motivo: "tope", respuestasHoy: TOPE_DIARIO });
  const { estado: devuelto } = aplicarEvento(e, { tipo: "devolver" }, AHORA);
  assert.equal(aplicarEvento(devuelto, texto("hola"), AHORA).accion, "contestar");
});

test("diaGuatemala usa la hora de Guatemala", () => {
  assert.equal(diaGuatemala(new Date("2026-12-18T05:30:00Z")), "2026-12-17");
  assert.equal(diaGuatemala(new Date("2026-12-18T06:30:00Z")), "2026-12-18");
});

test("pasarAByron y contarRespuesta", () => {
  const p = pasarAByron(estado(), "Pidió hablar con una persona", AHORA);
  assert.equal(p.dueno, "byron");
  assert.equal(p.motivo, "Pidió hablar con una persona");
  assert.equal(p.desde, AHORA.getTime());
  assert.equal(contarRespuesta(estado({ respuestasHoy: 3 }), AHORA).respuestasHoy, 4);
  const nuevoDia = contarRespuesta(estado({ respuestasHoy: 30, dia: "2026-12-16" }), AHORA);
  assert.equal(nuevoDia.respuestasHoy, 1);
  assert.equal(nuevoDia.dia, HOY);
});

test("no muta el estado de entrada", () => {
  const e = estado({ respuestasHoy: 2, precios: { productos: [100], otros: [5] } });
  const copia = structuredClone(e);
  Object.freeze(e);
  Object.freeze(e.precios);
  Object.freeze(e.precios.productos);
  Object.freeze(e.precios.otros);
  aplicarEvento(e, texto("hola"), AHORA);
  aplicarEvento(e, eco, AHORA);
  aplicarEvento(e, { tipo: "devolver" }, AHORA);
  pasarAByron(e, "x", AHORA);
  contarRespuesta(e, AHORA);
  assert.deepEqual(e, copia);
});

test("con 49 respuestas del día todavía contesta (la 50 se permite)", () => {
  const r = aplicarEvento(estado({ respuestasHoy: TOPE_DIARIO - 1 }), texto("hola"), AHORA);
  assert.equal(r.estado.dueno, "bot");
  assert.equal(r.accion, "contestar");
});

test("el pedido del carrito gana al tope diario", () => {
  const msg = buildOrderMessage({ items: [item], ref: "SNR-A7K2M" });
  const r = aplicarEvento(estado({ respuestasHoy: TOPE_DIARIO }), texto(msg), AHORA);
  assert.equal(r.estado.motivo, "Pedido del carrito SNR-A7K2M");
  assert.equal(r.accion, "traspasar");
});

test("pedido del carrito sin línea Ref: motivo sin referencia", () => {
  const r = aplicarEvento(estado(), texto("Hola Sonoro, quiero pedir:\n\n1x algo"), AHORA);
  assert.equal(r.estado.dueno, "byron");
  assert.equal(r.estado.motivo, "Pedido del carrito");
  assert.equal(r.accion, "traspasar");
});

test("chat de byron con día viejo: reinicia el conteo y sigue con byron", () => {
  const e = estado({ dueno: "byron", motivo: "x", dia: "2026-12-16", respuestasHoy: 40 });
  for (const ev of [texto("hola"), eco, noTexto("audio")]) {
    const r = aplicarEvento(e, ev, AHORA);
    assert.equal(r.estado.dueno, "byron");
    assert.equal(r.estado.respuestasHoy, 0);
    assert.equal(r.estado.dia, HOY);
    assert.equal(r.accion, "nada");
  }
});

test("sumarPrecios: une sin repetir, lo repetido pasa al final y cada lista se corta en MAX_PRECIOS", () => {
  assert.deepEqual(
    sumarPrecios({ productos: [1, 2, 3], otros: [9] }, { productos: [2, 4], otros: [] }),
    { productos: [1, 3, 2, 4], otros: [9] },
  );
  const muchos = Array.from({ length: MAX_PRECIOS }, (_, i) => i);
  const r = sumarPrecios({ productos: muchos, otros: [] }, { productos: [5000, 5001], otros: [] });
  assert.equal(r.productos.length, MAX_PRECIOS);
  assert.deepEqual(r.productos.slice(0, 1), [2]);
  assert.deepEqual(r.productos.slice(-2), [5000, 5001]);
});

test("devolver borra la respuesta descartada", () => {
  const conByron = pasarAByron(aplicarEvento(null, { tipo: "devolver" }, AHORA).estado, "x", AHORA);
  const e = { ...conByron, descartada: { texto: "a", porque: "b" } };
  assert.equal("descartada" in aplicarEvento(e, { tipo: "devolver" }, AHORA).estado, false);
  assert.ok(e.descartada);
});
