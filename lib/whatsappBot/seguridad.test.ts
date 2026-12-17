import test from "node:test";
import assert from "node:assert/strict";

import { UMBRAL_ENVIO_GRATIS_CENTS } from "../cart/envio.ts";
import { calcularCuotaCents, formatQ, lineaCuota } from "../format/precio.ts";
import {
  LARGO_MAXIMO,
  preciosEnTexto,
  PROMESAS_PROHIBIDAS,
  revisarRespuesta,
} from "./seguridad.ts";

test("preciosEnTexto lee las formas comunes", () => {
  assert.deepEqual(preciosEnTexto("Cuesta Q 2,450.00 o Q 408.34 al mes"), [245000, 40834]);
  assert.deepEqual(preciosEnTexto("Q1234"), [123400]);
  assert.deepEqual(preciosEnTexto("son Q 1,234 nada más"), [123400]);
  assert.deepEqual(preciosEnTexto("Q1,234.5"), [123450]);
  assert.deepEqual(preciosEnTexto("Q 89.50."), [8950]);
  assert.deepEqual(preciosEnTexto(formatQ(245000)), [245000]);
  assert.deepEqual(preciosEnTexto(lineaCuota(245000)), [40834]);
  assert.deepEqual(preciosEnTexto("Q 12,300.00 y Q 0.00"), [1230000, 0]);
});

test("preciosEnTexto no confunde códigos ni medidas con precios", () => {
  assert.deepEqual(preciosEnTexto('Serie SQ 12" D2 (SQ12-D2)'), []);
  assert.deepEqual(preciosEnTexto("Sin precios aquí, 4 Ω y 500 W"), []);
});

const permitidos = new Set([245000, 118000, 40834]);

test("revisarRespuesta: un precio que vino de una herramienta pasa", () => {
  assert.equal(revisarRespuesta(`El SQ12-D2 está en ${formatQ(245000)}.`, permitidos), null);
  assert.equal(revisarRespuesta(`Puede ser ${lineaCuota(245000)}.`, permitidos), null);
});

test("revisarRespuesta: un precio inventado se corrige nombrándolo", () => {
  const r = revisarRespuesta("Ese sale en Q 999.99, una ganga.", permitidos);
  assert.ok(r);
  assert.match(r, /999\.99/);
});

test("revisarRespuesta: sumas de 2 a 4 permitidos, y su cuota, pasan", () => {
  const suma = 245000 + 118000;
  assert.equal(revisarRespuesta(`Los dos suman ${formatQ(suma)}.`, permitidos), null);
  assert.equal(revisarRespuesta(`Le quedaría en ${lineaCuota(suma)}.`, permitidos), null);
  assert.equal(revisarRespuesta(`Dos unidades: ${formatQ(2 * 118000)}.`, permitidos), null);
  const cuatro = 245000 + 118000 * 3;
  assert.equal(revisarRespuesta(`Total ${formatQ(cuatro)}.`, permitidos), null);
  assert.equal(
    revisarRespuesta(`Cuota ${formatQ(calcularCuotaCents(cuatro, 6))}.`, permitidos),
    null,
  );
  // Cinco ya no: no es una suma que la red admita.
  assert.ok(revisarRespuesta(`Total ${formatQ(245000 + 118000 * 4)}.`, permitidos));
});

test("revisarRespuesta: el umbral de envío gratis está permitido", () => {
  const texto = `El envío es gratis en pedidos mayores a ${formatQ(UMBRAL_ENVIO_GRATIS_CENTS)}.`;
  assert.equal(revisarRespuesta(texto, new Set()), null);
});

test("revisarRespuesta: un precio de un turno anterior (ya en permitidos) no es inventado", () => {
  // El agente arma `permitidos` con los precios de TODA la conversación, así
  // que repetir en este turno un precio que dio antes no dispara el reintento.
  const deTurnosAnteriores = new Set([118000, calcularCuotaCents(118000, 6)]);
  const texto = `Como le comentaba, el PRX60C está en ${formatQ(118000)}.`;
  assert.equal(revisarRespuesta(texto, deTurnosAnteriores), null);
});

test("revisarRespuesta: promesas prohibidas", () => {
  const casos = [
    "La garantía es de 12 meses.",
    "Tiene 1 año de garantía.",
    "Tiene un año de garantía.",
    "Se lo enviamos hoy mismo.",
    "Le aviso cuando llegue.",
    "Le escribo mañana con el dato.",
    "Le hacemos un descuento.",
  ];
  for (const texto of casos) assert.ok(revisarRespuesta(texto, permitidos), texto);
  assert.ok(PROMESAS_PROHIBIDAS.length >= 5);
  assert.equal(
    revisarRespuesta(
      "La garantía cubre desperfectos de fábrica. ¿Le ayudo con algo más?",
      permitidos,
    ),
    null,
  );
});

test("revisarRespuesta: más largo que el tope → corrección", () => {
  assert.equal(LARGO_MAXIMO, 1500);
  const r = revisarRespuesta("a".repeat(1600), permitidos);
  assert.ok(r);
  assert.match(r, /1,?500|corto/i);
  assert.equal(revisarRespuesta("a".repeat(1500), permitidos), null);
});
