import test from "node:test";
import assert from "node:assert/strict";

import { UMBRAL_ENVIO_GRATIS_CENTS } from "../cart/envio.ts";
import { calcularCuotaCents, formatQ, lineaCuota } from "../format/precio.ts";
import {
  LARGO_MAXIMO,
  type PreciosPermitidos,
  montosDeLaPersona,
  preciosEnTexto,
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

test("preciosEnTexto lee también Q., minúscula, GTQ y «quetzales»", () => {
  assert.deepEqual(preciosEnTexto("Q.2,450.00"), [245000]);
  assert.deepEqual(preciosEnTexto("Q. 2,450"), [245000]);
  assert.deepEqual(preciosEnTexto("q 2,450.00"), [245000]);
  assert.deepEqual(preciosEnTexto("GTQ 2,450.00"), [245000]);
  assert.deepEqual(preciosEnTexto("gtq2450"), [245000]);
  assert.deepEqual(preciosEnTexto("son 2,450 quetzales"), [245000]);
  assert.deepEqual(preciosEnTexto("son 2450 Quetzales."), [245000]);
  assert.deepEqual(preciosEnTexto("2,450.50 quetzal"), [245050]);
  // Lo de formatQ y lineaCuota, igual que antes.
  assert.deepEqual(preciosEnTexto(`${formatQ(245000)} ${lineaCuota(245000)}`), [245000, 40834]);
  // Una palabra que empieza con q no es precio, ni un número cualquiera.
  assert.deepEqual(preciosEnTexto("que 12 bocinas, 4 quedan"), []);
});

test("revisarRespuesta: cada forma escrita de un precio no permitido se marca", () => {
  const nada: PreciosPermitidos = { productos: new Set(), otros: new Set() };
  for (const texto of [
    "Cuesta Q.2,450.00",
    "Cuesta Q. 2,450",
    "Cuesta q 2,450.00",
    "Cuesta GTQ 2,450.00",
    "Cuesta 2,450 quetzales",
    "Cuesta 2450 quetzales",
  ]) {
    const r = revisarRespuesta(texto, nada);
    assert.ok(r, texto);
    assert.match(r, /2,450\.00/, texto);
  }
  const conEse: PreciosPermitidos = { productos: new Set([245000]), otros: new Set() };
  assert.equal(revisarRespuesta("Cuesta 2,450 quetzales", conEse), null);
});

const permitidos: PreciosPermitidos = {
  productos: new Set([245000, 118000]),
  otros: new Set([40834]),
};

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
  // Los sumandos van escritos en el mensaje.
  const de = (total: string) => `${formatQ(245000)} y ${formatQ(118000)}: ${total}.`;
  const suma = 245000 + 118000;
  assert.equal(revisarRespuesta(de(`suman ${formatQ(suma)}`), permitidos), null);
  assert.equal(revisarRespuesta(de(`le quedaría en ${lineaCuota(suma)}`), permitidos), null);
  assert.equal(revisarRespuesta(de(`dos unidades, ${formatQ(2 * 118000)}`), permitidos), null);
  const cuatro = 245000 + 118000 * 3;
  assert.equal(revisarRespuesta(de(`total ${formatQ(cuatro)}`), permitidos), null);
  assert.equal(
    revisarRespuesta(de(`cuota ${formatQ(calcularCuotaCents(cuatro, 6))}`), permitidos),
    null,
  );
  // Cinco ya no: no es una suma que la red admita.
  assert.ok(revisarRespuesta(de(`total ${formatQ(245000 + 118000 * 4)}`), permitidos));
});

test("revisarRespuesta: solo los precios de producto se suman; tope, cuota y precio antes no", () => {
  // Dos productos de Q 1,000.00 y Q 500.00, y un tope de búsqueda de Q 2,350.00.
  const p: PreciosPermitidos = {
    productos: new Set([100000, 50000]),
    otros: new Set([235000, calcularCuotaCents(100000, 6), 120000]),
  };
  const de = (total: string) => `${formatQ(100000)} y ${formatQ(50000)}. ${total}.`;
  assert.equal(revisarRespuesta(de(`Juntos: ${formatQ(150000)}`), p), null);
  assert.equal(revisarRespuesta(`Tope: ${formatQ(235000)}.`, p), null);
  assert.equal(revisarRespuesta(`Antes: ${formatQ(120000)}.`, p), null);
  assert.equal(revisarRespuesta(de(`${lineaCuota(150000)}`), p), null);
  // 1,000 + 2,350 (el tope) no es una suma de productos.
  const r = revisarRespuesta(de(`Total: ${formatQ(335000)}`), p);
  assert.ok(r);
  assert.match(r, /3,350\.00/);
  // Ni precio + precio antes, ni precio + cuota.
  assert.ok(revisarRespuesta(de(`Total: ${formatQ(220000)}`), p));
  assert.ok(revisarRespuesta(de(`Total: ${formatQ(100000 + calcularCuotaCents(100000, 6))}`), p));
});

test("revisarRespuesta: el umbral de envío gratis está permitido", () => {
  const texto = `El envío es gratis en pedidos mayores a ${formatQ(UMBRAL_ENVIO_GRATIS_CENTS)}.`;
  assert.equal(revisarRespuesta(texto, { productos: new Set(), otros: new Set() }), null);
});

test("revisarRespuesta: un precio de un turno anterior (ya en permitidos) no es inventado", () => {
  // El agente arma `permitidos` con los precios de TODA la conversación, así
  // que repetir en este turno un precio que dio antes no dispara el reintento.
  const deTurnosAnteriores: PreciosPermitidos = {
    productos: new Set([118000]),
    otros: new Set([calcularCuotaCents(118000, 6)]),
  };
  const texto = `Como le comentaba, el PRX60C está en ${formatQ(118000)}.`;
  assert.equal(revisarRespuesta(texto, deTurnosAnteriores), null);
});

test("revisarRespuesta: más largo que el tope → corrección", () => {
  assert.equal(LARGO_MAXIMO, 1500);
  const r = revisarRespuesta("a".repeat(1600), permitidos);
  assert.ok(r);
  assert.match(r, /1,?500|corto/i);
  assert.equal(revisarRespuesta("a".repeat(1500), permitidos), null);
});

test("revisarRespuesta: un total vale solo si los precios que suma están en el mensaje", () => {
  assert.ok(revisarRespuesta(`Los dos suman ${formatQ(245000 + 118000)}.`, permitidos));
  assert.equal(
    revisarRespuesta(
      `Uno vale ${formatQ(245000)} y el otro ${formatQ(118000)}: juntos ${formatQ(363000)}.`,
      permitidos,
    ),
    null,
  );
});

test("revisarRespuesta: tras muchas consultas, un precio inventado no pasa por ser una suma", () => {
  // 100 productos de Q 100.00 a Q 2,575.00: casi todo monto es suma de algunos.
  const muchos: PreciosPermitidos = {
    productos: new Set(Array.from({ length: 100 }, (_, i) => 10000 + i * 2500)),
    otros: new Set(),
  };
  for (const inventado of [310000, 505000, 777500]) {
    assert.ok(
      revisarRespuesta(`Ese equipo está en ${formatQ(inventado)}.`, muchos),
      `${inventado}`,
    );
  }
});

test("preciosEnTexto: la negrita y los espacios no esconden un precio", () => {
  assert.deepEqual(preciosEnTexto("Q *9,999.00*"), [999900]);
  assert.deepEqual(preciosEnTexto("*Q  9,999.00*"), [999900]);
  assert.deepEqual(preciosEnTexto("hasta Q 2,000, con todo"), [200000]);
});

// Sin la moneda no se adivina: un precio escrito así lo encuentra revision.ts.
test("preciosEnTexto solo lee montos con su moneda", () => {
  for (const t of [
    "Se lo dejo en 2,999.00",
    "El total es 3,500",
    "Le queda de 2014",
    "Potencia total: 1,600",
    "Confirmarle al 100% que le queda",
  ])
    assert.deepEqual(preciosEnTexto(t), [], t);
});

test("revisarRespuesta: en dólares nunca, aunque el número esté permitido", () => {
  for (const texto of ["Cuesta $2,450.00.", "Son US$ 2,450."]) {
    assert.match(revisarRespuesta(texto, permitidos) ?? "", /quetzales/, texto);
  }
});

test("montosDeLaPersona: las cifras que escribió, tal cual; ni dólares ni cifras chicas", () => {
  for (const [texto, montos] of [
    ["tengo 1500", [150000]],
    ["Se lo dejo en 1375q", [137500]],
    ["se lo dejo en 1,375.50.", [137550]],
    ["$300", []],
    ["US$ 1,200", []],
    ["quiero 4 bocinas de 6.5", []],
    ["tengo dos mil", []],
  ] as const) {
    assert.deepEqual(montosDeLaPersona(texto), montos, texto);
  }
});
