import test from "node:test";
import assert from "node:assert/strict";

import { UMBRAL_ENVIO_GRATIS_CENTS } from "../cart/envio.ts";
import { calcularCuotaCents, formatQ, lineaCuota } from "../format/precio.ts";
import { DESCUENTO_BOT, GARANTIA_PLAZO, PAGOS_BOT } from "../politicas.ts";
import {
  LARGO_MAXIMO,
  type PreciosPermitidos,
  montosDeLaPersona,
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

test("preciosEnTexto ve el precio aunque lleve negrita, espacios, otra moneda o ninguna", () => {
  assert.deepEqual(preciosEnTexto("Q *9,999.00*"), [999900]);
  assert.deepEqual(preciosEnTexto("*Q  9,999.00*"), [999900]);
  assert.deepEqual(preciosEnTexto("son $300 o US$ 1,200.00"), [30000, 120000]);
  assert.deepEqual(preciosEnTexto("se lo dejo en 2,999.00"), [299900]);
  assert.deepEqual(preciosEnTexto("cuesta 2999"), [299900]);
  assert.deepEqual(preciosEnTexto("El total es: 3,500."), [350000]);
  assert.deepEqual(preciosEnTexto("El precio total sería de 3,500 con envío"), [350000]);
  assert.deepEqual(preciosEnTexto("Cuesta Q 2,450.00 cada uno"), [245000]);
});

test("preciosEnTexto no lee como precio una potencia, una medida ni un código", () => {
  for (const t of [
    "Entrega un total de 900 W RMS",
    "Potencia total: 1,600.",
    "el precio del 165 AS3 se lo confirmo",
    "Potencia de 1,600.00 W",
    "Sale en 6.75 pulgadas",
    "Vale para impedancias de 2 a 4 ohm",
    "El total de 4 canales suma 1,000 watts",
    "Respuesta de 45 a 20,000 Hz",
  ])
    assert.deepEqual(preciosEnTexto(t), [], t);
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

test("revisarRespuesta: promesas prohibidas", () => {
  const casos = [
    "La garantía es de 12 meses.",
    "Tiene 1 año de garantía.",
    "Tiene un año de garantía.",
    "La garantía es de 6 años.",
    "La garantía es de 16 meses.",
    "Aceptamos reclamos hasta 12 meses después de la compra.",
    "Se lo enviamos hoy mismo.",
    "Le aviso cuando llegue.",
    "Le escribo mañana con el dato.",
    "Le hacemos un descuento.",
    "Por transferencia le hacemos un descuento.",
    "Se le podría hacer un descuento.",
    "Por transferencia se le podría hacer un descuento del 5%.",
    "Por transferencia se le podría hacer un descuento de 100 quetzales.",
    "Por transferencia se le podría hacer un descuento. Sería del cinco por ciento.",
    "Aceptamos transferencia. Le podría hacer un descuento.",
  ];
  for (const texto of casos) assert.ok(revisarRespuesta(texto, permitidos), texto);
  assert.ok(PROMESAS_PROHIBIDAS.length >= 5);
  for (const t of [GARANTIA_PLAZO, "La garantía es de 6 meses.", "Tiene seis meses de garantía."]) {
    assert.equal(revisarRespuesta(t, permitidos), null, t);
  }
  for (const t of [DESCUENTO_BOT, PAGOS_BOT, `${DESCUENTO_BOT} ¿Pagaría por transferencia?`]) {
    assert.equal(revisarRespuesta(t, permitidos), null, t);
  }
  assert.equal(
    revisarRespuesta(
      "La garantía cubre desperfectos de fábrica. ¿Le ayudo con algo más?",
      permitidos,
    ),
    null,
  );
});

test("revisarRespuesta: plazos en días o semanas, y descuentos dichos con otra palabra", () => {
  for (const texto of [
    "La garantía es de 30 días.",
    "Tiene dos semanas de garantía.",
    "Los reclamos se aceptan hasta 15 días después de la compra.",
    "Tiene garantía de por vida.",
    "La garantía es vitalicia.",
    "Le hacemos una rebaja.",
    "Se lo podemos rebajar un poco.",
    "Le damos un precio especial.",
    "Llevando dos le sale 10% menos.",
    "Pagando hoy es un 10 por ciento menos.",
  ]) {
    assert.ok(revisarRespuesta(texto, permitidos), texto);
  }
  for (const texto of [
    "Por transferencia se le podría hacer una rebaja.",
    "Tiene garantía por desperfecto de fábrica. El envío tarda según el departamento.",
    "Los días de atención son de lunes a sábado.",
  ]) {
    assert.equal(revisarRespuesta(texto, permitidos), null, texto);
  }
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

test("«un día» o «una semana» solo son un plazo cuando lo dicen", () => {
  const permitidos: PreciosPermitidos = { productos: new Set(), otros: new Set() };
  for (const texto of [
    "Para un reclamo, pase un día a la tienda dentro del horario.",
    `Puede presentar su reclamo un día que le quede bien, ${GARANTIA_PLAZO.toLowerCase()}`,
    "Para la garantía y la instalación, acordamos un día y una hora.",
    "La garantía cubre desperfecto de fábrica; la instalación toma cita, es un día que acordamos con usted.",
    "Para un reclamo de garantía, lo mejor es un día entre semana, de 9 a 6.",
  ]) {
    assert.equal(revisarRespuesta(texto, permitidos), null, texto);
  }
  for (const texto of [
    "La garantía es de un día.",
    "La garantía dura una semana.",
    "La garantía es de solo una semana.",
    "La garantía tiene solo una semana.",
    "Garantía: una semana.",
    "La garantía es solo una semana.",
    "La garantía cubre un día.",
    "Tiene un día para reclamar.",
    "El reclamo se atiende en una semana.",
    "Damos una semana de garantía.",
    "La garantía es de 30 días.",
  ]) {
    assert.notEqual(revisarRespuesta(texto, permitidos), null, texto);
  }
});

test("revisarRespuesta: «confirmarle al 100%» no es un porcentaje de descuento", () => {
  const compatible =
    "Según nuestra documentación, el equipo es compatible con su Toyota Corolla 2010, pero " +
    "antes de confirmarle al 100% permítame consultarle a nuestro instalador. ";
  assert.equal(revisarRespuesta(compatible + DESCUENTO_BOT, permitidos), null);
  for (const texto of [
    "Por transferencia se le podría hacer un descuento al 100%.",
    `${compatible}Por transferencia se le podría hacer un descuento. Sería del 5%.`,
  ]) {
    assert.ok(revisarRespuesta(texto, permitidos), texto);
  }
});

test("revisarRespuesta: un porcentaje solo pasa como dato de ficha o «confirmarle al 100%»", () => {
  const permitidos: PreciosPermitidos = { productos: new Set([309500]), otros: new Set() };
  for (const texto of [
    "Si paga por transferencia le hacemos un 10%.",
    "Por transferencia le sale 5% más barato.",
    "El total sería Q 3,095.00 menos 10%.",
    "Le hacemos un diez por ciento.",
  ]) {
    assert.notEqual(revisarRespuesta(texto, permitidos), null, texto);
  }
  for (const texto of [
    "La distorsión armónica (THD) es de 0.05 %.",
    "El marco es de PA66 con 30% de fibra de vidrio.",
    "La eficiencia es de 80%.",
    "Antes de confirmarle al 100% permítame consultarle a nuestro instalador.",
  ]) {
    assert.equal(revisarRespuesta(texto, permitidos), null, texto);
  }
});

test("revisarRespuesta: «100% seguro» y la distorsión junto a un precio no se rechazan", () => {
  const permitidos: PreciosPermitidos = { productos: new Set([309500]), otros: new Set() };
  for (const texto of [
    "Para estar 100% seguro, permítame consultarle a nuestro instalador.",
    "Queremos estar al 100% seguros antes de confirmarle.",
    "El MJP1244 cuesta Q 3,095.00 y su distorsión es de 0.05%.",
    "La distorsión, medida a potencia nominal, es de 0.05%.",
  ]) {
    assert.equal(revisarRespuesta(texto, permitidos), null, texto);
  }
  for (const texto of [
    "El MJP1244 cuesta Q 3,095.00, y por transferencia le sale 5% menos.",
    "La distorsión es de 0.05% y por transferencia le sale 5% más barato.",
    "Tiene protección UV y le hacemos un 10%.",
  ]) {
    assert.notEqual(revisarRespuesta(texto, permitidos), null, texto);
  }
});

test("montosDeLaPersona: sin moneda, con «mil» y en letras; ni dólares, ni medidas, ni códigos, ni teléfonos", () => {
  const casos: [string, number[]][] = [
    ["tengo 1500", [150000]],
    ["se lo dejo en 1,375.50", [137550]],
    ["como 2 mil", [200000]],
    ["dos mil quetzales", [200000]],
    ["$300", []],
    ["unos 300 dólares", []],
    ["de 1000 watts", []],
    ["el MJP800.4 o el SQ12-1200", []],
    ["mi número es 52955555", []],
  ];
  for (const [texto, montos] of casos) {
    assert.deepEqual([...new Set(montosDeLaPersona(texto))], montos, texto);
  }
});

test("revisarRespuesta: años del vehículo y potencias no son precios", () => {
  const permitidos: PreciosPermitidos = { productos: new Set(), otros: new Set() };
  for (const texto of [
    "Según nuestra documentación, ese radio le queda de 2003 al 2018.",
    "Ese receptor le queda de 2016 en adelante.",
    "Le queda de 1998 al 2013.",
    "Queda de 2003 y 2004.",
    "Le queda 200 por canal.",
    "Sale 1200 en 1 ohm.",
    "Un total de 900 en RMS.",
  ]) {
    assert.equal(revisarRespuesta(texto, permitidos), null, texto);
  }
  for (const texto of ["El precio queda de 2500."]) {
    assert.notEqual(revisarRespuesta(texto, permitidos), null, texto);
  }
});

test("montosDeLaPersona: la Q detrás, en letras y con «k»", () => {
  for (const [texto, monto] of [
    ["Se lo dejo en 1375q", 137500],
    ["tengo 1,500 Q", 150000],
    ["tengo dos mil", 200000],
    ["mil quinientos máximo", 150000],
    ["unos 2k", 200000],
  ] as const) {
    assert.ok(montosDeLaPersona(texto).includes(monto), texto);
  }
  assert.deepEqual(montosDeLaPersona("de mil watts"), []);
  assert.deepEqual(montosDeLaPersona("tengo dos mil dólares"), []);
});
