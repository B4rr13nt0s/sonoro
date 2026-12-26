// Búsquedas típicas contra un catálogo real —la copia fija de pruebas/datos.ts—,
// para que un cambio de puntaje no rompa lo que ya funcionaba. Se comprueban cualidades de
// los primeros resultados —categoría, medida, marca—, no skus: el negocio
// edita el libro y los productos cambian, pero «radio» tiene que seguir dando
// radios. Cuando la hoja «Chat» reciba registros, sumar acá las búsquedas
// reales que fallaron.
import test from "node:test";
import assert from "node:assert/strict";

import { tarjetasBuscables } from "../catalog/buscables.ts";
import { MARCAS, PRODUCTOS_ACTIVOS } from "../../pruebas/datos.ts";
import { compararRelevancia } from "../catalog/orden.ts";
import { gruposDeAcote } from "./acotar.ts";
import { buscar, type ProductoBuscable } from "./busqueda.ts";

const PRIMEROS = 5;

const activos = PRODUCTOS_ACTIVOS;
const productos = tarjetasBuscables(activos);
const crudos = new Map(activos.map((p) => [p.sku, p]));

const enCategoria =
  (categoria: string) =>
  (p: ProductoBuscable): boolean =>
    p.categoria === categoria || (p.categoriasSecundarias ?? []).includes(categoria);

const nombreDice =
  (texto: string) =>
  (p: ProductoBuscable): boolean =>
    p.nombre.toLowerCase().includes(texto.toLowerCase());

const y =
  (...condiciones: ((p: ProductoBuscable) => boolean)[]) =>
  (p: ProductoBuscable): boolean =>
    condiciones.every((c) => c(p));

const CASOS: { consulta: string; cumple: (p: ProductoBuscable) => boolean }[] = [
  { consulta: "radio", cumple: enCategoria("Receptores") },
  { consulta: "estereo", cumple: enCategoria("Receptores") },
  { consulta: "radio carplay", cumple: enCategoria("Receptores") },
  { consulta: "pantalla 10", cumple: enCategoria("Receptores") },
  { consulta: "bajo", cumple: enCategoria("Subwoofers") },
  { consulta: "sub 12", cumple: y(enCategoria("Subwoofers"), nombreDice('12"')) },
  { consulta: "subwoofer 12", cumple: y(enCategoria("Subwoofers"), nombreDice('12"')) },
  { consulta: "subwoofer 12 memphis", cumple: y(nombreDice('12"'), (p) => p.marca === "Memphis") },
  {
    consulta: "subwoofers de 12 pulgadas marca memphis",
    cumple: y(enCategoria("Subwoofers"), nombreDice('12"'), (p) => p.marca === "Memphis"),
  },
  { consulta: "subwofer", cumple: enCategoria("Subwoofers") },
  { consulta: "bocinas de 6 pulgadas", cumple: enCategoria("Bocinas") },
  { consulta: "bocinas 6.5", cumple: y(enCategoria("Bocinas"), nombreDice('6.5"')) },
  { consulta: "tweeter", cumple: nombreDice("tweeter") },
  { consulta: "planta", cumple: enCategoria("Amplificadores") },
  { consulta: "amplificador 3 canales", cumple: enCategoria("Amplificadores") },
  {
    consulta: "amplificador 4 canales",
    cumple: y(enCategoria("Amplificadores"), nombreDice("4 canales")),
  },
  { consulta: "kit de instalacion", cumple: enCategoria("Kits") },
  { consulta: "cable rca", cumple: nombreDice("rca") },
  { consulta: "ecualizador", cumple: enCategoria("Ecualizadores") },
  { consulta: "eq", cumple: enCategoria("Ecualizadores") },
  { consulta: "insonorizacion", cumple: enCategoria("Insonorización") },
  { consulta: "jbl", cumple: (p) => p.marca === "JBL" },
  { consulta: "caja", cumple: nombreDice("cajón") },
  { consulta: "caja para sub", cumple: nombreDice("cajón") },
  { consulta: "bocinas de atras", cumple: enCategoria("Bocinas") },
];

for (const { consulta, cumple } of CASOS) {
  test(`«${consulta}»: los primeros ${PRIMEROS} son lo que se pidió`, () => {
    const primeros = buscar(productos, consulta, compararRelevancia).productos.slice(0, PRIMEROS);
    assert.ok(primeros.length > 0, "sin resultados");
    const fuera = primeros.filter((p) => !cumple(p)).map((p) => `${p.sku} (${p.categoria})`);
    assert.deepEqual(fuera, []);
  });
}

// Palabras comunes que el catálogo no usa no son errores de escritura: antes
// «atrás» → «otra», «potente» → «puente» y «rojo» → «mojo».
for (const consulta of [
  "bocinas de atras",
  "amplificador potente",
  "subwoofer potente 12",
  "bocinas fuertes",
  "amplificador rojo",
  "bocinas delgadas",
  "subwoofer mediano",
  "dan factura",
  "radio con vatios",
  "tablero del carro",
]) {
  test(`«${consulta}»: sin «Quizá quisiste decir»`, () => {
    assert.equal(buscar(productos, consulta, compararRelevancia).correccion, null);
  });
}

// «¿tenés…?», «ocupo…»: el verbo no describe el producto. Antes la búsqueda
// quedaba en «parcial» y el chat la olvidaba.
for (const consulta of [
  "tenés subwoofers de 12?",
  "¿qué subwoofers de 12 tienen?",
  "ocupo un subwoofer 12",
  "venden subwoofers de 12",
  "ando buscando un subwoofer de 12",
  "ustedes manejan subwoofers de 12",
]) {
  test(`«${consulta}»: igual que «subwoofers de 12»`, () => {
    const r = buscar(productos, consulta, compararRelevancia);
    const directa = buscar(productos, "subwoofers de 12", compararRelevancia);
    assert.equal(r.modo, "exacta");
    assert.deepEqual(
      r.productos.map((p) => p.sku),
      directa.productos.map((p) => p.sku),
    );
  });
}

test("un error de escritura de verdad se sigue corrigiendo", () => {
  // Singular o plural: gana el que más productos traen, y eso cambia con el libro.
  assert.match(buscar(productos, "bosinas", compararRelevancia).correccion ?? "", /^bocinas?$/);
});

// El 6 de «Stage 6» es el nivel del sistema, no 6" («bocinas 6», abajo), pero
// quien lo escribe completo lo tiene que encontrar.
test("«sistema stage 6» encuentra los sistemas Stage 6", () => {
  const primero = buscar(productos, "sistema stage 6", compararRelevancia).productos[0];
  assert.ok(primero && nombreDice("stage 6")(primero), primero?.nombre ?? "sin resultados");
});

test('«stage 6», con o sin más palabras, da los sistemas Stage 6 y no bocinas de 6.5"', () => {
  for (const consulta of ["stage 6", "tienen el stage 6?", "precio del stage 6"]) {
    const r = buscar(productos, consulta, compararRelevancia);
    assert.equal(r.modo, "exacta", consulta);
    const [primero] = r.productos;
    assert.ok(primero && nombreDice("stage 6")(primero), `${consulta}: ${primero?.nombre}`);
    // No todos lo dicen en el nombre; el código de un Stage 6 termina en STG6.
    for (const p of r.productos) assert.match(p.sku, /STG6$/, `${consulta}: ${p.nombre}`);
  }
});

test("un código exacto sale primero", () => {
  assert.equal(buscar(productos, "MJP1244", compararRelevancia).productos[0]?.sku, "MJP1244");
});

const CERCANAS: {
  consulta: string;
  cumple: (p: ProductoBuscable) => boolean;
}[] = [
  {
    consulta: "bocinas 6",
    cumple: y(enCategoria("Bocinas"), (p) => p.pulgadas === 5.25 || p.pulgadas === 6.5),
  },
  {
    consulta: "amplificador 3 canales",
    cumple: y(enCategoria("Amplificadores"), (p) => p.canales === 2 || p.canales === 4),
  },
  { consulta: "pantalla 10", cumple: y(enCategoria("Receptores"), (p) => p.pulgadas === 9) },
];

for (const { consulta, cumple } of CERCANAS) {
  test(`«${consulta}»: no existe, y se muestra lo más cercano`, () => {
    const r = buscar(productos, consulta, compararRelevancia);
    assert.equal(r.modo, "cercana");
    assert.ok(r.cercania);
    assert.ok(r.productos.length > 0, "sin resultados");
    const fuera = r.productos
      .filter((p) => !cumple(p))
      .map((p) => `${p.sku} (${p.pulgadas ?? p.canales})`);
    assert.deepEqual(fuera, []);
  });
}

// Búsquedas reales de la hoja «Chat» (noviembre de 2026). «6 pulgadas» es la
// medida comercial de 6.5" (`MEDIDAS_COMERCIALES`), y la categoría nombrada
// va antes que el accesorio que la menciona en su nombre.
const esMemphis = (p: ProductoBuscable): boolean => p.marca === "Memphis";
const de65 = (p: ProductoBuscable): boolean => p.pulgadas === 6.5 || p.pulgadas === 6.75;
const DEL_CHAT: {
  consulta: string;
  /** Lo que tienen que cumplir TODOS los de la categoría pedida, y los primeros cinco. */
  cumple: (p: ProductoBuscable) => boolean;
  categoria: string;
  aviso?: string;
}[] = [
  {
    consulta: "bocina de 6 pulgadas marca memphis",
    categoria: "Bocinas",
    cumple: y(esMemphis, de65),
    aviso: 'Tamaño 6" leído como 6.5"',
  },
  {
    consulta: "bocina 6” memphis",
    categoria: "Bocinas",
    cumple: y(esMemphis, de65),
    aviso: 'Tamaño 6" leído como 6.5"',
  },
  { consulta: "bocinas de 6.5” marca memphis", categoria: "Bocinas", cumple: y(esMemphis, de65) },
  { consulta: "bocina de 6 pulgadas", categoria: "Bocinas", cumple: de65 },
  { consulta: "bocinas de 6.5”", categoria: "Bocinas", cumple: (p) => p.pulgadas === 6.5 },
  { consulta: "bocinas de 6.5 pulgadas", categoria: "Bocinas", cumple: (p) => p.pulgadas === 6.5 },
  {
    consulta: "subwoofer 12 memphis",
    categoria: "Subwoofers",
    cumple: y(esMemphis, nombreDice('12"')),
  },
  { consulta: "sub 12”", categoria: "Subwoofers", cumple: nombreDice('12"') },
  { consulta: "subwoofer de 12 pulgadas", categoria: "Subwoofers", cumple: nombreDice('12"') },
  { consulta: "subwoofer de 10 pulgadas", categoria: "Subwoofers", cumple: nombreDice('10"') },
  {
    consulta: "subwoofers de 12 pulgadas marca memphis",
    categoria: "Subwoofers",
    cumple: y(esMemphis, nombreDice('12"')),
  },
];

for (const { consulta, categoria, cumple, aviso } of DEL_CHAT) {
  test(`«${consulta}» (hoja «Chat»): todos los de ${categoria} que piden, y primero`, () => {
    const r = buscar(productos, consulta, compararRelevancia);
    assert.equal(r.modo, "exacta");
    if (aviso) assert.ok(r.aplicados.includes(aviso), r.aplicados.join(" · "));
    // Los primeros cinco son de la categoría y cumplen.
    const fuera = r.productos
      .slice(0, PRIMEROS)
      .filter((p) => !(enCategoria(categoria)(p) && cumple(p)))
      .map((p) => `${p.sku} (${p.categoria})`);
    assert.deepEqual(fuera, []);
    // Ningún producto de la categoría que cumple queda fuera, y todos van antes
    // que lo de otras categorías (accesorios, cajones).
    const esperados = productos.filter((p) => enCategoria(categoria)(p) && cumple(p));
    const primeros = r.productos
      .slice(0, esperados.length)
      .map((p) => p.sku)
      .sort();
    assert.deepEqual(primeros, esperados.map((p) => p.sku).sort());
  });
}

// Marca y el dato que define a cada categoría (diciembre de 2026): los
// primeros son de la categoría y cumplen, y no queda fuera ninguno que cumpla.
const conDato =
  (campo: string, valor: unknown) =>
  (p: ProductoBuscable): boolean =>
    (crudos.get(p.sku)?.atributos as Record<string, unknown> | undefined)?.[campo] === valor;
const POR_CATEGORIA: {
  consulta: string;
  categoria: string;
  cumple: (p: ProductoBuscable) => boolean;
}[] = [
  {
    consulta: "sub de 12 pulgadas rockford",
    categoria: "Subwoofers",
    cumple: y((p) => p.marca === "Rockford Fosgate", conDato("medida", '12"')),
  },
  {
    consulta: "subwoofer de doce pulgadas",
    categoria: "Subwoofers",
    cumple: conDato("medida", '12"'),
  },
  {
    consulta: "subwoofer 12 4 ohms memphis",
    categoria: "Subwoofers",
    cumple: y(esMemphis, conDato("medida", '12"'), conDato("impedancia_ohm", 4)),
  },
  {
    consulta: "subwoofer de 10 dos ohms",
    categoria: "Subwoofers",
    cumple: y(conDato("medida", '10"'), conDato("impedancia_ohm", 2)),
  },
  {
    consulta: "bajo de 10 cerwin vega",
    categoria: "Subwoofers",
    cumple: y((p) => p.marca === "Cerwin Vega", conDato("medida", '10"')),
  },
  {
    consulta: "amplificador 4 canales kbt",
    categoria: "Amplificadores",
    cumple: y((p) => p.marca === "KBT", conDato("canales", 4)),
  },
  {
    consulta: "amplificador cuatro canales",
    categoria: "Amplificadores",
    cumple: conDato("canales", 4),
  },
  {
    consulta: "amplificador de dos canales",
    categoria: "Amplificadores",
    cumple: conDato("canales", 2),
  },
  {
    consulta: "planta monoblock memphis",
    categoria: "Amplificadores",
    cumple: y(esMemphis, conDato("canales", 1)),
  },
  {
    consulta: "amplificador 1500 watts",
    categoria: "Amplificadores",
    cumple: (p) => p.potenciaW === 1500,
  },
  {
    consulta: "radio pioneer 2 din",
    categoria: "Receptores",
    cumple: y((p) => p.marca === "Pioneer", conDato("formato", "2-din")),
  },
  { consulta: "radio de un din", categoria: "Receptores", cumple: conDato("formato", "1-din") },
  {
    consulta: "pantalla con android auto",
    categoria: "Receptores",
    cumple: conDato("android_auto", true),
  },
  {
    consulta: "pantalla 9 pulgadas pioneer",
    categoria: "Receptores",
    cumple: y((p) => p.marca === "Pioneer", conDato("pantalla_pulg", 9)),
  },
  { consulta: "ecualizador 7 bandas", categoria: "Ecualizadores", cumple: conDato("bandas", 7) },
  {
    consulta: "ecualizador cerwin vega",
    categoria: "Ecualizadores",
    cumple: (p) => p.marca === "Cerwin Vega",
  },
  { consulta: "kit 4 awg", categoria: "Kits", cumple: conDato("calibre_awg", 4) },
  {
    consulta: "kit para mas de 1500 w",
    categoria: "Kits",
    cumple: (p) => (p.potenciaW ?? 0) > 1500,
  },
  { consulta: "insonorizante", categoria: "Insonorización", cumple: () => true },
  {
    consulta: "bocinas seis por nueve rockford",
    categoria: "Bocinas",
    cumple: y((p) => p.marca === "Rockford Fosgate", conDato("medida", '6x9"')),
  },
  { consulta: "bocinas de seis pulgadas", categoria: "Bocinas", cumple: de65 },
  {
    consulta: "tweeter rockford",
    categoria: "Bocinas",
    cumple: y((p) => p.marca === "Rockford Fosgate", conDato("configuracion", "tweeter")),
  },
];

for (const { consulta, categoria, cumple } of POR_CATEGORIA) {
  test(`«${consulta}»: todos los de ${categoria} que cumplen, y primero`, () => {
    const r = buscar(productos, consulta, compararRelevancia);
    assert.equal(r.modo, "exacta");
    const esperados = productos.filter((p) => enCategoria(categoria)(p) && cumple(p));
    assert.ok(esperados.length > 0, "el catálogo no tiene ninguno: revisar el caso");
    const primeros = r.productos
      .slice(0, esperados.length)
      .map((p) => p.sku)
      .sort();
    assert.deepEqual(primeros, esperados.map((p) => p.sku).sort());
  });
}

test("«subwoofer»: para acotar ofrece sus medidas y marcas", async () => {
  const marcas = MARCAS.map((m) => ({ nombre: m.nombre, slug: m.slug }));
  const grupos = gruposDeAcote(
    buscar(productos, "subwoofer", compararRelevancia).productos,
    marcas,
  );
  const medida = grupos.find((g) => g.campo === "medida");
  assert.deepEqual(
    medida?.opciones.map((o) => o.etiqueta),
    ['6.5"', '8"', '10"', '12"', '15"'],
  );
  assert.ok(grupos.some((g) => g.campo === "marca"));
});

test("un código escrito con otros separadores encuentra SU producto, primero", () => {
  const fallos: string[] = [];
  for (const p of productos) {
    // Solo códigos de letras y números: «STAGE 6» o «80» también son palabras.
    if (!/[a-z]/i.test(p.sku) || !/\d/.test(p.sku) || !/[\s.-]/.test(p.sku)) continue;
    for (const escrito of [p.sku.replace(/[\s-]+/g, " "), p.sku.replace(/[\s-]+/g, "-")]) {
      const primero = buscar(productos, escrito, compararRelevancia).productos[0];
      if (primero?.sku !== p.sku) fallos.push(`${escrito} → ${primero?.sku ?? "nada"}`);
    }
  }
  assert.deepEqual(fallos, []);
});

test("«X para Y» muestra X, no los productos que nombran las dos cosas", () => {
  const primeros = (q: string) =>
    buscar(productos, q, compararRelevancia).productos.slice(0, PRIMEROS);
  for (const q of ["amplificador para subwoofer", "planta para sub", "amplificador para bocinas"]) {
    assert.deepEqual(
      primeros(q).map((p) => p.categoria),
      Array(PRIMEROS).fill("Amplificadores"),
      q,
    );
  }
  for (const p of primeros("cable para amplificador")) {
    assert.match(p.nombre, /cable/i, `cable para amplificador → ${p.nombre}`);
  }
  assert.match(primeros('alza para bocinas de 6.5"')[0]?.nombre ?? "", /alza/i);
});

test("decir algo más junto al presupuesto no cambia los resultados", () => {
  const skus = (q: string) => buscar(productos, q, compararRelevancia).productos.map((p) => p.sku);
  const base = skus("bocinas tengo 900");
  assert.ok(base.length > 0);
  for (const cola of [
    "nomas",
    "gracias",
    "por ahora",
    "de sobra",
    "solo",
    "maximo",
    "que me ofrece",
    "en total",
    "por favor",
  ]) {
    assert.deepEqual(skus(`bocinas tengo 900 ${cola}`), base, cola);
  }
});

test("«barato» y «económico» ordenan de menor a mayor precio y se dice", () => {
  for (const [q, categoria] of [
    ["bocinas baratas", "Bocinas"],
    ["las bocinas mas economicas", "Bocinas"],
    ["subwoofer barato de 12", "Subwoofers"],
    ["tienen algo barato", null],
    ["lo mas barato", null],
  ] as const) {
    const r = buscar(productos, q, compararRelevancia);
    // Lo de la categoría nombrada, primero; dentro de cada grupo, por precio.
    const delTipo = r.productos.filter(
      (p) => !categoria || [p.categoria, ...(p.categoriasSecundarias ?? [])].includes(categoria),
    );
    assert.ok(delTipo.length > 0, q);
    assert.deepEqual(r.productos.slice(0, delTipo.length), delTipo, q);
    const precios = delTipo.map((p) => p.precioCents);
    assert.deepEqual(
      precios,
      [...precios].sort((a, b) => a - b),
      q,
    );
    assert.ok(r.aplicados.includes("De menor a mayor precio"), q);
  }
});

test("«De menor a mayor precio» solo se dice cuando de verdad se ordenó", () => {
  for (const q of ["radio barato de 1000", "bocinas baratas", "parlantes baratos xyzzy"]) {
    const r = buscar(productos, q, compararRelevancia);
    if (r.modo === "parcial") assert.ok(!r.aplicados.includes("De menor a mayor precio"), q);
  }
});

test("lo negado queda fuera de los resultados", () => {
  for (const consulta of ["bocinas no memphis", "bocinas que no sean memphis"]) {
    const r = buscar(productos, consulta, compararRelevancia);
    assert.ok(r.productos.length > 0, consulta);
    assert.ok(
      r.productos.every((p) => p.marca !== "Memphis"),
      consulta,
    );
  }
  // Lo que se niega sin ser marca no filtra: ni elige ni excluye.
  const skus = (q: string) => buscar(productos, q, compararRelevancia).productos.map((p) => p.sku);
  assert.deepEqual(skus("bocinas no de 6.5"), skus("bocinas"));
  assert.deepEqual(skus("subwoofer sin caja"), skus("subwoofer"));
});

test("«me cotiza», «habrá», «me interesa» e «info» no se buscan", () => {
  // Los mismos productos; el orden puede variar por la frase entera en el nombre.
  const skus = (q: string) =>
    buscar(productos, q, compararRelevancia)
      .productos.map((p) => p.sku)
      .sort();
  for (const [dicho, igual] of [
    ["me cotiza bocinas jbl", "bocinas jbl"],
    ["habra subwoofers de 12", "subwoofers de 12"],
    ["me interesa un radio", "un radio"],
    ["tendran amplificadores", "amplificadores"],
    ["quisiera unas bocinas", "unas bocinas"],
    ["estoy buscando bocinas jbl", "bocinas jbl"],
    ["info de bocinas", "bocinas"],
  ]) {
    assert.ok(skus(igual).length > 0, igual);
    assert.deepEqual(skus(dicho), skus(igual), dicho);
  }
});

test("«pero nada de focal» muestra lo que no es Focal", () => {
  const r = buscar(productos, "pero nada de focal", compararRelevancia);
  assert.ok(r.productos.length > 0);
  assert.ok(r.productos.every((p) => p.marca !== "Focal"));
});

test("consultas: «que cueste», «que valga» no se buscan como producto", () => {
  for (const c of ["que cueste menos de 1500", "algo que valga menos de 1000"]) {
    assert.ok(buscar(productos, c, compararRelevancia).productos.length > 0, c);
  }
});
