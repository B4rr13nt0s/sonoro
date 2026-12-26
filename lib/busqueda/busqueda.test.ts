import test from "node:test";
import assert from "node:assert/strict";

import type { Atributos, ProductoTarjeta } from "../catalog/types.ts";
import {
  buscar,
  canonizar,
  clavesDeAtributos,
  distancia,
  interpretar,
  normalizar,
  numerosDeAtributos,
  raiz,
  specsCoincidentes,
  sugerir,
  type ProductoBuscable,
} from "./busqueda.ts";

function producto(
  nombre: string,
  marca: string,
  sku: string,
  extra: Partial<ProductoBuscable> = {},
): ProductoBuscable {
  const base: ProductoTarjeta = {
    sku,
    slug: sku.toLowerCase(),
    nombre,
    marca,
    categoria: "Subwoofers",
    precioCents: 100000,
    disponibilidad: "disponible",
    destacado: false,
    imagenes: [],
    specsDestacadas: [],
  };
  return { ...base, ...extra };
}

const COR = producto('Subwoofer Coronel de 12" COR2-124D', "KBT", "COR2-124D", {
  uso: ["carro"],
  precioCents: 80000,
  potenciaW: 500,
  pulgadas: 12,
  claves: clavesDeAtributos({
    medida: '12"',
    potencia_rms_w: 500,
    impedancia_ohm: 4,
    bobinas: "doble",
  }),
});
const SUB2 = producto('Subwoofer Marino de 10" MM1024', "Memphis", "MM1024", {
  uso: ["marino", "motorsports"],
  precioCents: 250000,
  potenciaW: 300,
  pulgadas: 10,
  claves: clavesDeAtributos({ medida: '10"', impedancia_ohm: 2, bobinas: "doble" }),
});
const PRX = producto("Amplificador Power Reference PRX1500.1V2", "Memphis", "PRX1500.1V2", {
  uso: ["carro"],
  precioCents: 300000,
  potenciaW: 1500,
  canales: 1,
  categoria: "Amplificadores",
  claves: clavesDeAtributos({ canales: 1, clase: "D", potencia_rms_w: 1500 }),
});
const AMP4 = producto("Amplificador de 4 canales XED4", "Rockford Fosgate", "XED4", {
  uso: ["carro"],
  precioCents: 120000,
  canales: 4,
  categoria: "Amplificadores",
  claves: clavesDeAtributos({ canales: 4, clase: "AB" }),
});
const BOC = producto('Bocinas coaxiales de 6.5" MJP6', "Memphis", "MJP6", {
  uso: ["carro", "marino"],
  precioCents: 45000,
  pulgadas: 6.5,
  categoria: "Bocinas",
  claves: clavesDeAtributos({ medida: '6.5"', configuracion: "coaxial-2v" }),
});
const RADIO = producto('Pantalla de 7" DMH-A375BT', "Pioneer", "DMH-A375BT", {
  uso: ["carro"],
  precioCents: 260000,
  pulgadas: 7,
  categoria: "Receptores",
  claves: clavesDeAtributos({
    pantalla_pulg: 7,
    carplay: true,
    android_auto: true,
    formato: "2-din",
  }),
});
const CATALOGO = [COR, SUB2, PRX, AMP4, BOC, RADIO];

// Un producto contra una consulta, por la vía real (`buscar`): solo cuenta la
// coincidencia exacta, no el «quizá quisiste decir» ni la parcial.
function coincide(p: ProductoBuscable, consulta: string): boolean {
  const r = buscar([p], consulta);
  return r.modo === "exacta" && r.productos.length > 0;
}

const skus = (r: { productos: ProductoBuscable[] }) => r.productos.map((p) => p.sku).sort();

test("coincide: cada palabra en cualquier campo y en cualquier orden", () => {
  assert.equal(coincide(COR, normalizar("kbt subwoofer")), true);
  assert.equal(coincide(COR, normalizar("12 kbt")), true);
  assert.equal(coincide(PRX, normalizar("memphis amplificador")), true);
  assert.equal(coincide(PRX, normalizar("  MEMPHIS   amplificador ")), true);
});

test("coincide: si una sola palabra falta, no coincide", () => {
  assert.equal(coincide(COR, normalizar("kbt amplificador")), false);
  assert.equal(coincide(PRX, normalizar("rockford amplificador")), false);
});

test("coincide: sin acentos ni mayúsculas", () => {
  const insono = producto("Lámina de insonorización", "Sonoro", "INS-1");
  assert.equal(coincide(insono, normalizar("INSONORIZACION lamina")), true);
});

test("relevancia: la frase entera pesa más que las palabras repartidas", () => {
  const frase = producto("Subwoofer Coronel 12 A", "KBT", "A-1");
  const repartidas = producto("Subwoofer 12 Coronel B", "KBT", "B-1");
  const codigo = producto("Subwoofer COR2-124D importado", "KBT", "C-1");
  const otro = producto("Subwoofer otro", "KBT", "COR2-124D");

  assert.deepEqual(
    buscar([repartidas, frase], "coronel 12").productos.map((p) => p.sku),
    ["A-1", "B-1"],
  );
  // El sku exacto pesa más que el código dentro de un nombre.
  assert.deepEqual(
    buscar([codigo, otro], "cor2-124d").productos.map((p) => p.sku),
    ["COR2-124D", "C-1"],
  );
  // Una palabra que ningún producto trae no puntúa.
  assert.equal(buscar([COR], "amplificador").productos.length, 0);
});

test("plural y singular dan lo mismo", () => {
  assert.equal(raiz("bocinas"), "bocina");
  assert.equal(raiz("amplificadores"), "amplificador");
  assert.equal(raiz("subwoofers"), "subwoofer");
  assert.equal(raiz("cables"), "cable");
  assert.equal(raiz("kits"), "kit");
  assert.equal(raiz("mclass"), "mclass");
  assert.deepEqual(skus(buscar(CATALOGO, "bocina")), skus(buscar(CATALOGO, "bocinas")));
  assert.deepEqual(skus(buscar(CATALOGO, "amplificadores")), ["PRX1500.1V2", "XED4"]);
});

test("canonizar: las maneras de escribir una medida llegan a una sola", () => {
  assert.equal(canonizar("12 pulgadas"), '12"');
  assert.equal(canonizar("12in"), '12"');
  assert.equal(canonizar("6,5 pulg"), '6.5"');
  assert.equal(canonizar("6x9"), '6x9"');
  assert.equal(canonizar('6x9"'), '6x9"');
  assert.equal(canonizar("4 ohms"), "4ohm");
  assert.equal(canonizar("4 ω"), "4ohm");
  assert.equal(canonizar("1,600 w"), "1600w");
  assert.equal(canonizar("1000 watts"), "1000w");
  assert.equal(canonizar("4 canales"), "4ch canales");
  assert.equal(canonizar("clase d"), "clase-d clase");
  assert.equal(canonizar("2 din"), "2din");
  assert.equal(canonizar("5 metros"), "5m");
  assert.equal(canonizar("8 mm"), "8mm");
});

test("canonizar: números con letras delante de su unidad, y «6 por 9»", () => {
  assert.equal(canonizar("cuatro canales"), "4ch canales");
  assert.equal(canonizar("doce pulgadas"), '12"');
  assert.equal(canonizar("dos ohms"), "2ohm");
  assert.equal(canonizar("radio de un din"), "radio de 1din");
  assert.equal(canonizar("seis por nueve"), '6x9"');
  assert.equal(canonizar("6 por 9"), '6x9"');
  assert.equal(canonizar("cinco por siete"), '5x7"');
  // Sin unidad detrás, la palabra se queda: «un subwoofer», «dos bocinas».
  assert.equal(canonizar("un subwoofer"), "un subwoofer");
  assert.equal(canonizar("dos bocinas"), "dos bocinas");
  assert.equal(canonizar("2 por 1"), "2 por 1");
});

test("kits: la capacidad recomendada se filtra como potencia", () => {
  const kit = (sku: string, capacidad_w: number) =>
    producto(`Kit de instalación calibre 4 ${sku}`, "KBT", sku, {
      categoria: "Kits",
      ...numerosDeAtributos({ calibre_awg: 4, capacidad_w }),
    });
  const kits = [kit("K12", 1200), kit("K20", 2000), kit("K25", 2500)];
  assert.deepEqual(skus(buscar(kits, "kit para mas de 1500 w")), ["K20", "K25"]);
  assert.deepEqual(skus(buscar(kits, "kit de unos 2000 watts")), ["K20"]);
});

test("medidas: «12 pulgadas», «2 ohm», «500w», «4 canales», «clase d»", () => {
  assert.deepEqual(skus(buscar(CATALOGO, "12 pulgadas")), ["COR2-124D"]);
  assert.deepEqual(skus(buscar(CATALOGO, 'subwoofer 10"')), ["MM1024"]);
  assert.deepEqual(skus(buscar(CATALOGO, "subwoofer 2 ohm")), ["MM1024"]);
  assert.deepEqual(skus(buscar(CATALOGO, "500w")), ["COR2-124D"]);
  assert.deepEqual(skus(buscar(CATALOGO, "4 canales")), ["XED4"]);
  assert.deepEqual(skus(buscar(CATALOGO, "amplificador clase d")), ["PRX1500.1V2"]);
  assert.deepEqual(skus(buscar(CATALOGO, "doble bobina")), ["COR2-124D", "MM1024"]);
  assert.deepEqual(skus(buscar(CATALOGO, "carplay")), ["DMH-A375BT"]);
  assert.deepEqual(skus(buscar(CATALOGO, "7 pulgadas")), ["DMH-A375BT"]);
  assert.deepEqual(skus(buscar(CATALOGO, "coaxiales 2 vias")), ["MJP6"]);
});

test("una medida es una palabra entera: «500w» no es «1500w»", () => {
  assert.equal(coincide(PRX, normalizar("500w")), false);
  assert.equal(coincide(PRX, normalizar("1500w")), true);
});

test("un número suelto no se cuela por las specs", () => {
  // «1» aparece dentro de «1500w» y de «PRX1500.1V2»: solo cuenta en nombre o código.
  assert.equal(coincide(AMP4, normalizar("500")), false);
});

test("un número suelto de una o dos cifras no se cuela dentro de un código", () => {
  // «12» está dentro de «MJM612», pero ese es un sub de 6.5": no es un 12.
  const caros = (a: ProductoBuscable, b: ProductoBuscable) => b.precioCents - a.precioCents;
  const de65 = producto('Subwoofer MOJO Mini de 6.5" MJM612', "Memphis", "MJM612", {
    precioCents: 239500,
  });
  const de12 = producto('Subwoofer MOJO Pro de 12" MJP1244', "Memphis", "MJP1244", {
    precioCents: 209500,
  });
  const skus = (consulta: string) =>
    buscar([de65, de12], consulta, caros).productos.map((p) => p.sku);
  assert.deepEqual(skus("subwoofer 12"), ["MJP1244"]);
  assert.deepEqual(skus("subwoofer 12 memphis"), ["MJP1244"]);
  // Ni el código que cierra el nombre: el «6» de «PPS4-6» (un medio rango de 6.5").
  const pps = producto('Bocina de medio rango de 6.5" PPS4-6', "Rockford Fosgate", "PPS4-6");
  assert.equal(coincide(pps, "bocina 6"), false);
  // Un pedazo de código de tres cifras o más lo sigue encontrando.
  assert.deepEqual(skus("612"), ["MJM612"]);
});

test("sinónimos: cómo lo dice la gente", () => {
  assert.deepEqual(skus(buscar(CATALOGO, "sub")), ["COR2-124D", "MM1024"]);
  assert.deepEqual(skus(buscar(CATALOGO, "parlantes")), ["MJP6"]);
  assert.deepEqual(skus(buscar(CATALOGO, "radio")), ["DMH-A375BT"]);
  assert.deepEqual(skus(buscar(CATALOGO, "planta")), ["PRX1500.1V2", "XED4"]);
});

test("lo que dice el nombre pesa más que lo que solo coincide por sinónimo", () => {
  const radio = producto("Radio de carro AM/FM R1", "X", "R1", { categoria: "Receptores" });
  const r = buscar([RADIO, radio], "radio");
  assert.deepEqual(
    r.productos.map((p) => p.sku),
    ["R1", "DMH-A375BT"],
  );
});

test("la palabra que nombra la categoría pesa más que la que solo aparece en las specs", () => {
  const caros = (a: ProductoBuscable, b: ProductoBuscable) => b.precioCents - a.precioCents;
  // Un convertidor cuya ficha dice «radio» no es un radio, aunque sea más caro.
  const convertidor = producto("Convertidor de alta a baja KHL-4", "KBT", "KHL-4", {
    categoria: "Accesorios",
    precioCents: 900000,
    specsDestacadas: [{ etiqueta: "Entradas", valor: "Desde las salidas de bocina del radio" }],
  });
  assert.deepEqual(
    buscar([convertidor, RADIO], "radio", caros).productos.map((p) => p.sku),
    ["DMH-A375BT", "KHL-4"],
  );
  const procesador = producto("Procesador de graves MEMBX", "Memphis", "MEMBX", {
    categoria: "Accesorios",
    precioCents: 900000,
    specsDestacadas: [{ etiqueta: "Entrada", valor: "Señal de alto y bajo nivel" }],
  });
  assert.deepEqual(
    buscar([procesador, COR], "bajo", caros).productos.map((p) => p.sku),
    ["COR2-124D", "MEMBX"],
  );
});

test("una palabra que el catálogo trae tal cual no se corrige: «bocina» no es «bobina»", () => {
  // COR dice «doble bobina» en sus claves; no hay bocinas de 7".
  const r = buscar([COR, BOC], "bocinas de 7 pulgadas");
  assert.equal(r.modo, "cercana");
  assert.deepEqual(skus(r), ["MJP6"]);
  // Lo que nadie trae sigue corrigiéndose.
  assert.deepEqual(skus(buscar([COR, BOC], "bocnas")), ["MJP6"]);
});

test("parcial: la palabra que dice qué producto es pesa más que el número", () => {
  // Ninguna pantalla es de 10": van primero las pantallas, después el sub de
  // 10", aunque el desempate (precio ↑) prefiera al sub.
  // La pantalla no trae su medida como dato: no hay «más cercana» que ofrecer.
  const baratos = (a: ProductoBuscable, b: ProductoBuscable) => a.precioCents - b.precioCents;
  const pantalla = producto('Pantalla de 7" P7', "X", "P7", {
    categoria: "Receptores",
    precioCents: 900000,
  });
  const r = buscar([SUB2, pantalla], "pantalla 10", baratos);
  assert.equal(r.modo, "parcial");
  assert.deepEqual(
    r.productos.map((p) => p.sku),
    ["P7", "MM1024"],
  );
});

const bocina = (medida: NonNullable<Atributos["medida"]>, sku: string) =>
  producto(`Bocinas coaxiales de ${medida} ${sku}`, "X", sku, {
    categoria: "Bocinas",
    ...numerosDeAtributos({ medida }),
    claves: clavesDeAtributos({ medida }),
  });
const BOC525 = bocina('5.25"', "A525");
const BOC69 = bocina('6x9"', "A69");
const BOC8 = bocina('8"', "A8");
const BOCINAS = [BOC525, BOC, BOC69, BOC8];

test("cercana: sin la medida pedida, la más cercana de arriba y la de abajo", () => {
  // Un número suelto junto a la palabra se lee como pulgadas. (Con la unidad,
  // «6 pulgadas» es la medida comercial de 6.5": ver abajo.)
  const r = buscar(BOCINAS, "bocinas 6");
  assert.equal(r.modo, "cercana");
  assert.equal(r.cercania, 'Ninguno es de 6". Los más cercanos son de 5.25" y 6.5".');
  // Primero la más cercana: 6.5" está a media pulgada, 5.25" a tres cuartos.
  assert.deepEqual(
    r.productos.map((p) => p.sku),
    ["MJP6", "A525"],
  );
  const siete = buscar(BOCINAS, "bocinas de 7 pulgadas");
  assert.equal(siete.modo, "cercana");
  assert.equal(siete.cercania, 'Ninguno es de 7". Los más cercanos son de 6.5" y 8".');
});

test('medida comercial: «6 pulgadas» son las de 6.5", y se avisa', () => {
  for (const consulta of ["bocinas de 6 pulgadas", "bocina 6” memphis", "bocinas 6 in"]) {
    const r = buscar(BOCINAS, consulta);
    assert.equal(r.modo, "exacta", consulta);
    assert.deepEqual(skus(r), ["MJP6"], consulta);
    assert.deepEqual(r.aplicados, ['Tamaño 6" leído como 6.5"'], consulta);
    assert.equal(r.cercania, null, consulta);
  }
  // «de 5» son las de 5.25".
  const cinco = buscar(BOCINAS, "bocinas de 5 pulgadas");
  assert.deepEqual(skus(cinco), ["A525"]);
  assert.deepEqual(cinco.aplicados, ['Tamaño 5" leído como 5.25"']);
  // Escrita tal cual, sin aviso. Y una 6x9" sigue siendo otra medida.
  assert.deepEqual(buscar(BOCINAS, "bocinas de 6.5 pulgadas").aplicados, []);
  assert.ok(!buscar(BOCINAS, "bocinas de 6 pulgadas").productos.some((p) => p.sku === "A69"));
});

test('medida comercial: si hay de 6" tal cual, también salen, y el aviso nombra solo lo que entró', () => {
  // El catálogo no trae bocinas de 6", y por eso `medida` no lo acepta.
  const de6 = producto('Bocinas coaxiales de 6" A6', "X", "A6", {
    categoria: "Bocinas",
    pulgadas: 6,
    claves: '6"',
  });
  const r = buscar([de6, BOC, BOC525], "bocinas de 6 pulgadas");
  assert.deepEqual(skus(r), ["A6", "MJP6"]);
  assert.deepEqual(r.aplicados, ['Tamaño 6" leído como 6.5"']);
  assert.deepEqual(buscar([de6], "bocinas de 6 pulgadas").aplicados, []);
});

test("categoría nombrada: los de esa categoría antes que un accesorio que la menciona", () => {
  // El nombre del alza trae la consulta entera («bocinas de 6.5"»), y antes
  // salía primero; la rejilla empataba con el subwoofer.
  const alza = producto('Alza para bocinas de 6.5"', "KBT", "KSM-8", {
    categoria: "Accesorios",
    precioCents: 15000,
    destacado: true,
  });
  const rejilla = producto('Rejilla para subwoofer de 12" PRXG12', "Memphis", "PRXG12", {
    categoria: "Accesorios",
    destacado: true,
  });
  const sub = producto('Subwoofer Power Reference de 12" PRX12FT', "Memphis", "PRX12FT", {
    pulgadas: 12,
    claves: clavesDeAtributos({ medida: '12"' }),
  });
  const porSku = (r: { productos: ProductoBuscable[] }) => r.productos.map((p) => p.sku);
  assert.deepEqual(porSku(buscar([alza, BOC], 'bocinas de 6.5"')), ["MJP6", "KSM-8"]);
  assert.deepEqual(porSku(buscar([rejilla, sub], "subwoofer 12 memphis")), ["PRX12FT", "PRXG12"]);
  // Un código escrito sigue mandando.
  assert.deepEqual(porSku(buscar([alza, BOC], "KSM-8"))[0], "KSM-8");
});

test("cercana: una 6x9 es otra medida; sale con «6x9», no con «6»", () => {
  assert.deepEqual(skus(buscar(BOCINAS, "bocinas 6x9")), ["A69"]);
  assert.ok(!buscar(BOCINAS, "bocinas 6").productos.some((p) => p.sku === "A69"));
});

test("cercana: si solo hay de un lado, la de ese lado", () => {
  const r = buscar([RADIO, SUB2], "pantalla 10");
  assert.equal(r.modo, "cercana");
  assert.equal(r.cercania, 'Ninguno es de 10". El más cercano es de 7".');
  assert.deepEqual(skus(r), ["DMH-A375BT"]);
});

test("cercana: canales", () => {
  const r = buscar(CATALOGO, "amplificador 3 canales");
  assert.equal(r.modo, "cercana");
  assert.equal(r.cercania, "Ninguno es de 3 canales. Los más cercanos son de 1 y 4 canales.");
  assert.deepEqual(
    r.productos.map((p) => p.sku),
    ["XED4", "PRX1500.1V2"],
  );
});

test("cercana: un precio que nadie cumple trae los de precio más cercano, sin ese filtro", () => {
  const r = buscar(CATALOGO, "subwoofer menos de 500");
  assert.equal(r.modo, "cercana");
  assert.equal(
    r.cercania,
    "Ninguno cuesta menos de Q 500.00. Estos son los de precio más cercano.",
  );
  assert.deepEqual(
    r.productos.map((p) => p.sku),
    ["COR2-124D", "MM1024"],
  );
  assert.deepEqual(r.aplicados, []);
});

test("cercana: potencia", () => {
  const r = buscar(CATALOGO, "subwoofer de mas de 1000 w");
  assert.equal(r.modo, "cercana");
  assert.equal(r.cercania, "Ninguno tiene más de 1000 W. El más cercano es de 500 W.");
  assert.deepEqual(skus(r), ["COR2-124D"]);
});

test("cercana: con dos datos que faltan no se adivina cuál soltar", () => {
  const r = buscar(BOCINAS, "bocinas 7 pulgadas menos de 100");
  assert.notEqual(r.modo, "cercana");
  assert.equal(r.cercania, null);
});

test("cercana: si todo coincide, no hay aviso", () => {
  assert.equal(buscar(BOCINAS, "bocinas 8").cercania, null);
  assert.deepEqual(skus(buscar(BOCINAS, "bocinas 8")), ["A8"]);
});

test("palabras vacías: «marca» presenta a la marca, no se busca", () => {
  const r = buscar(CATALOGO, "subwoofers de 12 pulgadas marca kbt");
  assert.equal(r.modo, "exacta");
  assert.deepEqual(skus(r), ["COR2-124D"]);
});

test("palabras vacías: «bocinas para carro» pide solo bocinas", () => {
  assert.deepEqual(skus(buscar(CATALOGO, "bocinas para carro")), ["MJP6"]);
  assert.deepEqual(skus(buscar(CATALOGO, "bocinas de")), ["MJP6"]);
});

test("distancia: transposición y letra de más o de menos", () => {
  assert.equal(distancia("pioneer", "pionner", 2), 1);
  assert.equal(distancia("pioneer", "pioner", 2), 1);
  assert.equal(distancia("pioneer", "pioneer", 2), 0);
  assert.equal(distancia("pioneer", "memphis", 2), 3);
});

test("errores de escritura: «rokford amplificador» llega a Rockford", () => {
  const r = buscar(CATALOGO, "rokford amplificador");
  assert.equal(r.modo, "aproximada");
  assert.deepEqual(skus(r), ["XED4"]);
  assert.equal(r.correccion, "rockford amplificador");
});

test("errores de escritura: «subwofer» y «pionner»", () => {
  assert.deepEqual(skus(buscar(CATALOGO, "subwofer")), ["COR2-124D", "MM1024"]);
  assert.deepEqual(skus(buscar(CATALOGO, "pionner")), ["DMH-A375BT"]);
});

test("no se perdonan errores en palabras cortas ni en números", () => {
  assert.equal(buscar(CATALOGO, "kbs").productos.length, 0);
  // Lo que se está tecleando (prefijo) no es un error: coincide como siempre.
  assert.equal(buscar(CATALOGO, "rockfor").modo, "exacta");
  assert.equal(buscar(CATALOGO, "13").productos.length, 0);
});

test("si hay coincidencia exacta, no se mezclan las aproximadas", () => {
  const r = buscar(CATALOGO, "memphis");
  assert.equal(r.modo, "exacta");
  assert.equal(r.correccion, null);
  assert.deepEqual(skus(r), ["MJP6", "MM1024", "PRX1500.1V2"]);
});

test("parcial: si no coinciden todas las palabras, las que coinciden con alguna", () => {
  const r = buscar(CATALOGO, "apple carplay");
  assert.equal(r.modo, "parcial");
  assert.deepEqual(skus(r), ["DMH-A375BT"]);
});

test("sin nada parecido: vacío", () => {
  const r = buscar(CATALOGO, "zzzz qqqq");
  assert.equal(r.productos.length, 0);
});

test("el desempate se aplica entre los del mismo puntaje", () => {
  const baratos = (a: ProductoBuscable, b: ProductoBuscable) => a.precioCents - b.precioCents;
  const caro = producto("Bocina cara", "Z", "Z1", { precioCents: 900000 });
  const barato = producto("Bocina barata", "Z", "Z2", { precioCents: 1000 });
  assert.deepEqual(
    buscar([caro, barato], "bocina", baratos).productos.map((p) => p.sku),
    ["Z2", "Z1"],
  );
});

test("sugerir: marcas, categorías y productos mientras se teclea", () => {
  const marcas = [
    { nombre: "Memphis", slug: "memphis" },
    { nombre: "Rockford Fosgate", slug: "rockford-fosgate" },
  ];
  const categorias = [
    { nombre: "Subwoofers", slug: "subwoofers" },
    { nombre: "Bocinas", slug: "bocinas" },
  ];
  const mem = sugerir(CATALOGO, marcas, categorias, "mem");
  assert.deepEqual(
    mem.marcas.map((m) => m.slug),
    ["memphis"],
  );

  const sub = sugerir(CATALOGO, marcas, categorias, "sub");
  assert.deepEqual(
    sub.categorias.map((c) => c.slug),
    ["subwoofers"],
  );
  assert.equal(sub.productos.length, 2);

  // Con error de escritura y por segunda palabra del nombre
  assert.deepEqual(
    sugerir(CATALOGO, marcas, categorias, "rockfor").marcas.map((m) => m.slug),
    ["rockford-fosgate"],
  );
  assert.deepEqual(
    sugerir(CATALOGO, marcas, categorias, "fosgate").marcas.map((m) => m.slug),
    ["rockford-fosgate"],
  );

  // Una letra no sugiere nada; lo parcial tampoco
  assert.deepEqual(sugerir(CATALOGO, marcas, categorias, "m").productos, []);
  assert.deepEqual(sugerir(CATALOGO, marcas, categorias, "apple carplay").productos, []);
});

test("clavesDeAtributos: sin atributos no hay claves", () => {
  assert.equal(clavesDeAtributos(undefined), "");
  assert.equal(clavesDeAtributos({ canales: 4, clase: "AB" }), "4ch canales clase-ab clase");
  assert.equal(
    clavesDeAtributos({ canales: 4, clase: "AB/D" }),
    "4ch canales clase-ab clase-d clase",
  );
});

test("amplificadores: la potencia por impedancia se busca por vatios y por ohms", () => {
  const amp = producto("Amplificador monoblock CM-1500X1", "Memphis", "CM-1500X1", {
    categoria: "Amplificadores",
    claves: clavesDeAtributos({
      canales: 1,
      potencia_rms_w: [
        { w: 1500, ohm: 1 },
        { w: 500, ohm: 4 },
      ],
    }),
  });
  assert.equal(coincide(amp, normalizar("1500w")), true);
  assert.equal(coincide(amp, normalizar("500 w")), true);
  assert.equal(coincide(amp, normalizar("4 ohm")), true);
  assert.equal(coincide(amp, normalizar("2 ohm")), false);
});

test("categoría: «marino», «lancha» y «utv» filtran por el dato, no por el nombre", () => {
  // MM1024 es marino y motorsports; MJP6 es de carro y marino y su nombre no lo dice.
  assert.deepEqual(skus(buscar(CATALOGO, "marino")), ["MJP6", "MM1024"]);
  assert.deepEqual(skus(buscar(CATALOGO, "lancha")), ["MJP6", "MM1024"]);
  assert.deepEqual(skus(buscar(CATALOGO, "utv")), ["MM1024"]);
  assert.deepEqual(skus(buscar(CATALOGO, "bocinas marinas")), ["MJP6"]);
  assert.deepEqual(skus(buscar(CATALOGO, "subwoofer motorsports")), ["MM1024"]);
});

test("categoría: carro excluye lo que no es de carro, y un producto sin `uso` es de carro", () => {
  assert.deepEqual(skus(buscar(CATALOGO, "subwoofer carro")), ["COR2-124D"]);
  const sinUso = producto("Cable RCA", "X", "RCA1", { categoria: "Accesorios" });
  assert.deepEqual(skus(buscar([sinUso, SUB2], "cable carro")), ["RCA1"]);
  assert.equal(buscar([sinUso], "marino").productos.length, 0);
});

test("categoría: se aplica también a los errores de escritura y se anuncia", () => {
  const r = buscar(CATALOGO, "marino subwofer");
  assert.equal(r.modo, "aproximada");
  assert.deepEqual(skus(r), ["MM1024"]);
  assert.deepEqual(r.usos, ["marino"]);
  assert.deepEqual(r.aplicados, ["Categoría marino"]);
});

test("rangos de precio: «menos de Q 1,000», «hasta 3000», «más de 2,000»", () => {
  assert.deepEqual(skus(buscar(CATALOGO, "menos de Q 1,000")), ["COR2-124D", "MJP6"]);
  assert.deepEqual(skus(buscar(CATALOGO, "amplificador hasta 1200")), ["XED4"]);
  assert.deepEqual(skus(buscar(CATALOGO, "mas de 2500")), ["DMH-A375BT", "PRX1500.1V2"]);
  // «hasta» incluye el número; «menos de», no.
  assert.deepEqual(skus(buscar(CATALOGO, "hasta 800")), ["COR2-124D", "MJP6"]);
  assert.deepEqual(skus(buscar(CATALOGO, "menos de 800")), ["MJP6"]);
});

test("rangos de precio: entre dos cifras", () => {
  assert.deepEqual(skus(buscar(CATALOGO, "entre Q 1,000 y Q 2,600")), [
    "DMH-A375BT",
    "MM1024",
    "XED4",
  ]);
  const r = buscar(CATALOGO, "de 800 a 1200");
  assert.deepEqual(skus(r), ["COR2-124D", "XED4"]);
  assert.deepEqual(r.aplicados, ["Precio entre Q 800.00 y Q 1,200.00"]);
});

test("rangos de potencia, tamaño y canales", () => {
  assert.deepEqual(skus(buscar(CATALOGO, "mas de 400w")), ["COR2-124D", "PRX1500.1V2"]);
  assert.deepEqual(skus(buscar(CATALOGO, "subwoofer menos de 400 watts")), ["MM1024"]);
  assert.deepEqual(skus(buscar(CATALOGO, "de 8 a 10 pulgadas")), ["MM1024"]);
  assert.deepEqual(skus(buscar(CATALOGO, "mas de 10 pulgadas")), ["COR2-124D"]);
  assert.deepEqual(skus(buscar(CATALOGO, "mas de 2 canales")), ["XED4"]);
  assert.deepEqual(skus(buscar(CATALOGO, "potencia mayor a 1000")), ["PRX1500.1V2"]);
});

test("rangos: sin el dato no cumple, y un número chico sin unidad ni Q no es precio", () => {
  // BOC no trae potencia: un filtro de potencia no la deja pasar.
  assert.equal(skus(buscar(CATALOGO, "coaxiales mas de 100w")).length, 0);
  assert.equal(interpretar("menos de 12").restricciones.length, 0);
});

test("rangos: combinados con texto y categoría", () => {
  assert.deepEqual(skus(buscar(CATALOGO, "subwoofer marino menos de 3000")), ["MM1024"]);
  assert.deepEqual(skus(buscar(CATALOGO, "subwoofer carro de 10 a 12 pulgadas")), ["COR2-124D"]);
});

test("interpretar: una medida con letras pegadas no se vuelve precio", () => {
  assert.equal(interpretar("menos de 100mm").restricciones.length, 0);
  assert.equal(interpretar("hasta 124d").restricciones.length, 0);
});

test("potencia en puente: se busca la palabra y las cargas del texto descriptivo", () => {
  const amp = producto("Amplificador de 4 canales CM-1200X4", "Memphis", "CM-1200X4", {
    categoria: "Amplificadores",
    claves: clavesDeAtributos({
      canales: 4,
      potencia_rms_w: "180 W × 4 @ 2 Ω · 120 W × 4 @ 4 Ω · 360 W × 2 @ 4 Ω puente",
    }),
  });
  assert.equal(coincide(amp, normalizar("puente")), true);
  assert.equal(coincide(amp, normalizar("bridge")), true);
  assert.equal(coincide(amp, normalizar("360w puente")), true);
  assert.equal(coincide(amp, normalizar("2 ohm")), true);
  assert.equal(coincide(amp, normalizar("360 w @ 4 ohm")), true);
  assert.equal(coincide(amp, normalizar("360 w a 4 ohm estable")), true);
  assert.equal(coincide(amp, normalizar("1 ohm")), false);
});

test("numerosDeAtributos: potencia máxima, pulgadas y canales", () => {
  assert.deepEqual(numerosDeAtributos({ potencia_rms_w: 500, medida: '12"' }), {
    potenciaW: 500,
    pulgadas: 12,
  });
  assert.deepEqual(
    numerosDeAtributos({
      potencia_rms_w: [
        { w: 3000, ohm: 1 },
        { w: 900, ohm: 4 },
      ],
      canales: 1,
    }),
    { potenciaW: 3000, canales: 1 },
  );
  assert.equal(
    numerosDeAtributos({ potencia_rms_w: "180 W × 4 + 600 W × 1 @ 2 Ω · 360 W × 2 @ 4 Ω puente" })
      .potenciaW,
    600,
  );
  // Una 6x9" es otra medida, no una de 6": no entra en «de 6 a 7 pulgadas».
  assert.equal(numerosDeAtributos({ medida: '6x9"' }).pulgadas, undefined);
  assert.equal(numerosDeAtributos({ medida: '7/8"' }).pulgadas, 0.875);
  assert.equal(numerosDeAtributos({ medida: "50 mm" }).pulgadas, 1.97);
  assert.equal(numerosDeAtributos({ pantalla_pulg: 7 }).pulgadas, 7);
  assert.deepEqual(numerosDeAtributos(undefined), {});
});

test("canonizar: una medida dentro de un código no se toca", () => {
  assert.equal(canonizar("kse-2x12linex"), "kse-2x12linex");
  assert.equal(canonizar("r2-250x1"), "r2-250x1");
  assert.equal(canonizar("cm-3000x5"), "cm-3000x5");
  // Con espacios alrededor sigue siendo una medida.
  assert.equal(canonizar("bocinas 6x9 memphis"), 'bocinas 6x9" memphis');
  assert.equal(canonizar("bocinas de 6 x 9 pulgadas"), 'bocinas de 6x9"');
});

test("buscar: el código del producto lo encuentra, con o sin separadores", () => {
  const cajon = producto(
    'Cajón porteado doble 12" con recubrimiento Linex',
    "KBT",
    "KSE-2X12LINEX",
    {
      categoria: "Accesorios",
    },
  );
  const sub = producto('Subwoofer Champion Series 12" TS-W312D4', "Pioneer", "TS-W312D4");
  const todos = [cajon, sub, COR];
  for (const consulta of ["KSE-2X12LINEX", "kse-2x12linex", "kse2x12linex"]) {
    assert.deepEqual(
      buscar(todos, consulta).productos.map((p) => p.sku),
      ["KSE-2X12LINEX"],
      consulta,
    );
  }
  assert.deepEqual(
    buscar(todos, "tsw312d4").productos.map((p) => p.sku),
    ["TS-W312D4"],
  );
});

test("interpretar: «de N canales y M pies» no es un rango de canales", () => {
  assert.deepEqual(interpretar(normalizar("cable rca de 2 canales y 6 pies")).restricciones, []);
  assert.deepEqual(interpretar(normalizar("cable rca de 4 canales y 17 pies")).restricciones, []);
  // La unidad al final vale para los dos números.
  assert.equal(interpretar(normalizar("amplificador de 2 a 4 canales")).restricciones.length, 1);
  assert.equal(interpretar(normalizar("subwoofer de 12 y 15 pulgadas")).restricciones.length, 1);
  // Dos unidades distintas no forman un rango.
  assert.deepEqual(interpretar(normalizar("de 2 canales a 500 w")).restricciones, []);
});

test("buscar: el nombre completo de un cable RCA encuentra ese cable", () => {
  const cable = producto("Cable RCA de 2 canales y 16 pies RFI-16", "Rockford Fosgate", "RFI-16", {
    categoria: "Accesorios",
  });
  const otro = producto("Cable RCA de 4 canales y 17 pies RV417", "Cerwin Vega", "RV417", {
    categoria: "Accesorios",
  });
  const r = buscar([cable, otro], "Cable RCA de 2 canales y 16 pies RFI-16");
  assert.equal(r.modo, "exacta");
  assert.deepEqual(r.aplicados, []);
  assert.deepEqual(
    r.productos.map((p) => p.sku),
    ["RFI-16"],
  );
});

test("specsCoincidentes: la spec que muestra el dato pedido", () => {
  const sub = producto('Subwoofer de 12" S12', "X", "S12", {
    specsDestacadas: [
      { etiqueta: "Diámetro", valor: '12" (30 cm)' },
      { etiqueta: "Potencia RMS", valor: "500 W" },
      { etiqueta: "Impedancia", valor: "Bobina doble de 2 Ω" },
    ],
  });
  const etiquetas = (consulta: string) => specsCoincidentes(sub, consulta).map((s) => s.etiqueta);
  assert.deepEqual(etiquetas("subwoofer 2 ohm"), ["Impedancia"]);
  assert.deepEqual(etiquetas("subwoofer 12 pulgadas"), ["Diámetro"]);
  assert.deepEqual(etiquetas("subwoofer de mas de 300 w"), ["Potencia RMS"]);
  // Un 4 Ω que el producto no trae no muestra nada; tampoco una consulta sin dato.
  assert.deepEqual(etiquetas("subwoofer 4 ohm"), []);
  assert.deepEqual(etiquetas("subwoofer memphis"), []);
  assert.deepEqual(etiquetas("subwoofer menos de 1000"), []);
});

test("palabras que son claves de Object.prototype no rompen la búsqueda ni las sugerencias", () => {
  // `SINONIMOS[palabra] ?? []` devolvía la función heredada de «constructor» y
  // `/buscar?q=constructor` caía a «This page couldn't load».
  for (const w of ["constructor", "__proto__", "toString", "hasOwnProperty", "valueOf"]) {
    assert.doesNotThrow(() => buscar([COR], w), w);
    assert.doesNotThrow(() => sugerir([COR], [], [], w), w);
    assert.doesNotThrow(() => buscar([COR], `subwoofer ${w}`), w);
  }
});

test("interpretar: rangos con «a» y unidad al final, sin «de/entre» al frente", () => {
  const rangos: [string, string, number, number][] = [
    ["subwoofer 8 a 10 pulgadas", "pulgadas", 8, 10],
    ["bocinas 6.5 a 8 pulgadas", "pulgadas", 6.5, 8],
    ["amplificador 500 a 1000 watts", "potencia", 500, 1000],
    ["amplificador 2 a 4 canales", "canales", 2, 4],
    ["500 a 1000 quetzales", "precio", 500, 1000],
    ["Q500-Q1000", "precio", 500, 1000],
    ["q 500 - q 1000", "precio", 500, 1000],
    ["8-10 pulgadas", "pulgadas", 8, 10],
  ];
  for (const [consulta, campo, min, max] of rangos) {
    const { restricciones } = interpretar(normalizar(consulta));
    assert.equal(restricciones.length, 1, consulta);
    assert.deepEqual(
      [restricciones[0].campo, restricciones[0].min, restricciones[0].max],
      [campo, min, max],
      consulta,
    );
  }
});

test("interpretar: «alrededor de Q 1,250» es un rango de ±20 %", () => {
  const casos: [string, string, number, number][] = [
    ["bocina de 6.5 pulgadas alrededor de q1250", "precio", 1000, 1500],
    ["bocinas aproximadamente 1000 quetzales", "precio", 800, 1200],
    ["bocinas como de 1000", "precio", 800, 1200],
    ["sub cerca de Q 2,000", "precio", 1600, 2400],
    ["amplificador de unos 500 w", "potencia", 400, 600],
  ];
  for (const [consulta, campo, min, max] of casos) {
    const { restricciones, resto } = interpretar(normalizar(consulta));
    assert.equal(restricciones.length, 1, consulta);
    assert.deepEqual(
      [restricciones[0].campo, restricciones[0].min, restricciones[0].max],
      [campo, min, max],
      consulta,
    );
    assert.doesNotMatch(resto, /alrededor|aproximadamente|cerca|unos|como/, consulta);
  }
  // «como máximo» sigue siendo una cota, y una medida aproximada se queda como texto.
  const maximo = interpretar(normalizar("bocinas como maximo 1000")).restricciones;
  assert.deepEqual([maximo[0]?.min, maximo[0]?.max], [undefined, 1000]);
  assert.deepEqual(interpretar(normalizar("unos 6 pulgadas")).restricciones, []);
  // Y la búsqueda deja de caer a la parcial.
  const caras = producto('Bocinas de 6.5" CARA', "X", "CARA", {
    categoria: "Bocinas",
    precioCents: 500000,
    pulgadas: 6.5,
    claves: '6.5"',
  });
  const media = producto('Bocinas de 6.5" MEDIA', "X", "MEDIA", {
    categoria: "Bocinas",
    precioCents: 125000,
    pulgadas: 6.5,
    claves: '6.5"',
  });
  const r = buscar([caras, media], "bocina de 6.5 pulgadas alrededor de q1250");
  assert.equal(r.modo, "exacta");
  assert.deepEqual(skus(r), ["MEDIA"]);
  // formatQ separa la Q con un espacio duro.
  assert.deepEqual(
    r.aplicados.map((a) => a.replace(/\u00A0/g, " ")),
    ["Precio entre Q 1,000.00 y Q 1,500.00"],
  );
});

test("interpretar: «a» y «y» entre números sin unidad no son un rango", () => {
  for (const consulta of [
    "kit 4 a 8 awg",
    "subwoofer 8 y 10 pulgadas",
    "500-1000",
    "de 2 canales y 6 pies",
  ]) {
    assert.deepEqual(interpretar(normalizar(consulta)).restricciones, [], consulta);
  }
});

test("palabras que describen todo el catálogo («audio», «equipo») no vacían un filtro", () => {
  const MAR = producto('Bocina marina 6.5" MAR65', "KBT", "MAR65", { uso: ["marino"] });
  for (const q of ["audio marino", "equipo marino", "productos marinos"]) {
    assert.deepEqual(
      buscar([COR, MAR], q).productos.map((p) => p.sku),
      ["MAR65"],
      q,
    );
  }
  // Solas siguen buscándose: «audio» nunca queda sin nada que buscar.
  assert.equal(interpretar(normalizar("audio")).resto, "audio");
});

test("cercana con cota exclusiva: el valor justo en la cota es el más cercano", () => {
  // «más de 500 W»: el COR de exactamente 500 W no cumple, pero es lo más
  // cercano. Comparar con `<` estricto lo dejaba fuera y se mostraban los de 40 W.
  const SUB40 = producto('Subwoofer de 8" S40', "KBT", "S40", {
    uso: ["carro"],
    potenciaW: 40,
    pulgadas: 8,
  });
  const r = buscar([COR, SUB40], "subwoofer mas de 500 w");
  assert.equal(r.modo, "cercana");
  assert.deepEqual(skus(r), ["COR2-124D"]);
  assert.match(r.cercania ?? "", /500 W/);
});

test("cercana con cota exclusiva: si todos valen la cota, no sale una lista vacía con aviso roto", () => {
  const r = buscar(
    [PRX, producto("Amplificador mono M1", "Memphis", "M1", { canales: 1 })],
    "amplificador mas de 1 canales",
  );
  assert.equal(r.modo, "cercana");
  assert.ok(r.productos.length > 0);
  assert.doesNotMatch(r.cercania ?? "", /de {2}canales/);
});

test("«Quizá quisiste decir» conserva los filtros de la consulta", () => {
  const r = buscar([COR, SUB2, BOC], "subwofer menos de 1000");
  assert.equal(r.modo, "aproximada");
  assert.equal(r.correccion, "subwoofer menos de 1000");
  assert.ok(r.aplicados.some((a) => /Precio/.test(a)));
  // Y la consulta corregida da lo mismo que escribirla bien.
  const bien = buscar([COR, SUB2, BOC], r.correccion ?? "");
  assert.equal(bien.modo, "exacta");
  assert.deepEqual(skus(bien), skus(r));
});

test("«Quizá quisiste decir» no ofrece una consulta que da 0 resultados ni la misma consulta", () => {
  const ROLLO = producto("Rollo de insonorización RIN1", "Sonoro", "RIN1", {
    categoria: "Insonorización",
    uso: ["carro"],
  });
  // «rollo» existe, pero el filtro marino deja fuera todo lo que lo trae: el
  // botón llevaría a «Sin resultados».
  const r = buscar([SUB2, ROLLO], "lancha rolo");
  assert.equal(r.productos.length, 0);
  assert.equal(r.correccion, null);
  // Sin filtro que lo impida, la corrección sí se ofrece.
  const libre = buscar([SUB2, ROLLO], "rolo");
  assert.equal(libre.correccion, "rollo");
  // Una corrección que reescribe la consulta idéntica no es una corrección.
  for (const q of ["subwoofer", "clase h", "COR2-124D"]) {
    const c = buscar([COR, SUB2], q).correccion;
    assert.ok(c === null || normalizar(c) !== normalizar(q), q);
  }
});

test("soloExacta: igual que la búsqueda completa en lo exacto, vacío en el resto", () => {
  for (const q of ["subwoofer", "memphis", "COR2-124D", "subwofer", "zzzz", "bocinas 7 pulgadas"]) {
    const completa = buscar(CATALOGO, q);
    const rapida = buscar(CATALOGO, q, undefined, { soloExacta: true });
    const exacta = (r: typeof completa) => r.modo === "exacta" && r.productos.length > 0;
    assert.equal(exacta(rapida), exacta(completa), q);
    if (exacta(completa)) assert.deepEqual(skus(rapida), skus(completa), q);
    else assert.equal(rapida.productos.length > 0 && rapida.modo !== "exacta", false, q);
  }
});

test("la puntuación pegada a una palabra no rompe el filtro de uso ni se lee como errata", () => {
  const MAR = producto('Bocina marina 6.5" MAR65', "KBT", "MAR65", { uso: ["marino"] });
  for (const q of [
    "bocinas para lancha?",
    "¿bocinas para lancha?",
    "bocinas para lancha,",
    "bocinas para lancha.",
  ]) {
    const r = buscar([COR, MAR], q);
    assert.equal(r.modo, "exacta", q);
    assert.deepEqual(r.usos, ["marino"], q);
    assert.deepEqual(skus(r), ["MAR65"], q);
  }
  for (const q of ["subwoofer.", "subwoofer,", "subwoofer?"]) {
    const r = buscar([COR, SUB2], q);
    assert.equal(r.modo, "exacta", q);
    assert.equal(r.correccion, null, q);
  }
  // Un decimal o un millar adentro de un número no es puntuación de borde.
  assert.equal(interpretar(normalizar("bocinas 6.5 pulgadas")).resto.includes("6.5"), true);
});

test("«bluetooth» no trae productos de la marca KBT por el sinónimo «bt»", () => {
  const RADIOBT = producto("Receptor con Bluetooth MVH-X700BT", "Pioneer", "MVH-X700BT", {
    categoria: "Receptores",
  });
  const r = buscar([COR, RADIOBT], "bluetooth");
  assert.deepEqual(skus(r), ["MVH-X700BT"]);
});

test("artículos, posesivos y «precio» no son palabras del producto", () => {
  const ACC = producto("Soporte KSM-8", "Memphis", "KSM-8", {
    categoria: "Accesorios",
    claves: "una pieza",
  });
  assert.deepEqual(skus(buscar([BOC, ACC], "unas bocinas")), ["MJP6"]);
  assert.deepEqual(skus(buscar([BOC, ACC], "tu bocinas")), ["MJP6"]);
  const caros = buscar([COR, SUB2], "precio menos de 1000");
  assert.deepEqual(skus(caros), ["COR2-124D"]); // COR vale Q 800.00; MM1024, Q 2,500.00
});

test("las palabras de pregunta no son palabras del producto: «es» no coincide dentro de «Subwoofers»", () => {
  const AMP = producto("Amplificador de 4 canales AMP4", "Memphis", "AMP4", {
    categoria: "Amplificadores",
  });
  // Antes «es» coincidía por pedazo de palabra con las categorías en plural, y
  // «cuál es su horario» llegaba al nivel «parcial» con medio catálogo.
  for (const q of ["cuál es su horario", "cuánto es el iva", "dónde hay un horario"]) {
    const r = buscar([COR, SUB2, AMP], q);
    assert.equal(r.productos.length === 0 || r.modo !== "parcial", true, q);
    assert.deepEqual(skus(buscar([COR, SUB2, AMP], "es su horario")), []);
  }
  // Una palabra de producto al lado sigue buscándose.
  assert.deepEqual(skus(buscar([COR, SUB2, AMP], "cuál es el amplificador")), ["AMP4"]);
  // Solas, siguen siendo lo único que se escribió y se buscan como siempre.
  assert.ok(buscar([COR, SUB2, AMP], "es").productos.length > 0);
});

const tope = (q: string) => {
  const [r] = interpretar(q).restricciones;
  return r ? { campo: r.campo, min: r.min, max: r.max } : null;
};

test("interpretar: un tope dicho en negativo o al final es un máximo", () => {
  for (const q of [
    "subwoofer que no cueste mas de 1500",
    "no quiero gastar mas de 1500 en un subwoofer",
    "no mas que 1500",
    "que no pase de 1500",
    "sin pasarme de 1500",
    "no mayor a 1500",
    "menor de 1500",
    "abajo de 1500",
    "maximo de 1500",
    "no tengo mas de 1500",
    "no quisiera gastar mas de 1500",
    "que no se pase de 1500",
    "que no pase de los 1500",
    "no quiero pasarme de los 1500",
    "1500 o menos",
    "q1500 para abajo",
  ]) {
    assert.deepEqual(tope(q), { campo: "precio", min: undefined, max: 1500 }, q);
  }
  for (const q of ["no menos de 1500", "que no cueste menos de 1500", "1500 o mas"]) {
    assert.deepEqual(tope(q), { campo: "precio", min: 1500, max: undefined }, q);
  }
  assert.deepEqual(tope("500 w para arriba"), { campo: "potencia", min: 500, max: undefined });
  // «no, más de 1500» sigue siendo un mínimo.
  assert.deepEqual(tope("no, mas de 1500"), { campo: "precio", min: 1500, max: undefined });
});

test("canonizar: ohmios y fracciones de pulgada", () => {
  assert.equal(canonizar("sub 4 ohmios"), "sub 4ohm");
  assert.equal(canonizar("bocinas 6 1/2"), 'bocinas 6.5"');
  assert.equal(canonizar("bocinas 6-1/2 pulgadas"), 'bocinas 6.5"');
  assert.equal(canonizar("bocinas 6 3/4"), 'bocinas 6.75"');
  assert.equal(canonizar('bocinas 5 1/4"'), 'bocinas 5.25"');
  assert.equal(canonizar("las de 6 y medio"), 'las de 6.5"');
  assert.equal(canonizar('tweeter 7/8"'), 'tweeter 7/8"');
  assert.equal(canonizar('tweeter 3/4"'), 'tweeter 3/4"');
});

test("interpretar: «tengo N» es un presupuesto solo si el número es plata", () => {
  for (const q of [
    "tengo 1500",
    "solo tengo 1500 para bocinas",
    "tengo solo 1500",
    "nada mas tengo 1500 quetzales",
    "tengo q 1500 y quiero un subwoofer",
    "tengo 1500, que me ofrece",
    "tengo 1500 de presupuesto",
    "tengo 1500 nada mas",
    "cuento con 1500",
    "tengo 1500 o menos",
    // Lo que venga detrás no cambia que es plata.
    "tengo 1500 mas o menos",
    "tengo 1500 por favor",
    "tengo 1500 bocinas",
    "tengo 1500 aprox para un sub",
    "tengo 1500 en bocinas",
    "tengo 1500 en efectivo",
    "tengo 1500 ahorita",
    "tengo 1500 que me recomienda",
    "tengo 1500 pero quiero calidad",
    "bocinas, tengo 1500 q",
  ]) {
    assert.deepEqual(tope(q), { campo: "precio", min: undefined, max: 1500 }, q);
    // Lo que dice que es plata no queda como palabra que buscar.
    assert.doesNotMatch(interpretar(q).resto, /\b(solo|tengo|presupuesto|cuento|hasta)\b/, q);
  }
  // Un código, un año, una potencia por canal: no son plata.
  for (const q of [
    "tengo 165 as3",
    "tengo 2015 corolla bocinas",
    "tengo 300 por canal",
    "tengo 1000 watts",
    "tengo 500 rms",
    "tengo 2015 mazda",
    "tengo 165-as3",
  ]) {
    assert.equal(tope(q), null, q);
  }
  assert.deepEqual(tope("tengo 1000 subwoofer"), { campo: "precio", min: undefined, max: 1000 });
  // «o más» es un mínimo, y «tengo» no queda como palabra a buscar.
  assert.deepEqual(tope("tengo 1500 o mas"), { campo: "precio", min: 1500, max: undefined });
  assert.doesNotMatch(interpretar("tengo 1500 o mas").resto, /tengo/);
});

test("interpretar: un presupuesto en rango conserva las dos puntas", () => {
  for (const q of [
    "subwoofer presupuesto de 1000 a 1500",
    "mi presupuesto es de 1000 a 1500",
    "tengo un presupuesto de 1000 a 1500",
    "presupuesto entre 1000 y 1500",
    "presupuesto 1000-1500",
  ]) {
    assert.deepEqual(tope(q), { campo: "precio", min: 1000, max: 1500 }, q);
  }
  // Sin «entre», una «y» no hace un rango: lo que sigue es un año o un código.
  for (const q of ["mi presupuesto es de 1500 y 2015 el carro", "presupuesto 1500 y 612 bocinas"]) {
    assert.deepEqual(tope(q), { campo: "precio", min: undefined, max: 1500 }, q);
  }
});

test("interpretar: «para abajo del asiento» es un lugar, no un tope", () => {
  for (const q of [
    "un bajo de 10 pulgadas para abajo del sillon",
    "subwoofer de 1000 w para abajo del asiento",
    "amplificador de 4 canales para abajo del asiento",
    "bocinas de 500 w para arriba del tablero",
  ]) {
    assert.deepEqual(interpretar(q).restricciones, [], q);
  }
  // Solo si detrás viene un lugar.
  for (const q of [
    "1500 para abajo de precio",
    "1500 para abajo del precio",
    "de q1500 para abajo de ser posible",
  ]) {
    assert.deepEqual(tope(q), { campo: "precio", min: undefined, max: 1500 }, q);
  }
  assert.deepEqual(tope("500 w para arriba de potencia"), {
    campo: "potencia",
    min: 500,
    max: undefined,
  });
});

test("interpretar: lo que se agrega tras el presupuesto no lo cambia ni se busca", () => {
  // Por defecto un número tras «tengo» es plata, aunque parezca un año: es el
  // año del carro solo si lo que sigue nombra un carro. Con la lista al revés
  // —plata solo si sigue una palabra conocida— «tengo 2000 máximo» se perdía.
  for (const q of [
    "tengo 2000 maximo",
    "tengo 2000 solo",
    "tengo 2000 nomas",
    "tengo 2000 por ahora",
    "tengo 2000 de sobra",
    "tengo 2000 gracias",
    "tengo 2000 que me ofrece",
    "tengo 2000 en total",
    "tengo 2000 para mi carro",
    "tengo 2000 para mi toyota",
    "tengo 2015 exactos",
    "bocinas tengo 2000 de sobra",
  ]) {
    assert.deepEqual(tope(q), { campo: "precio", min: undefined, max: tope(q)?.max }, q);
    assert.ok([2000, 2015].includes(tope(q)?.max ?? 0), q);
  }
  for (const q of [
    "tengo 2015 corolla",
    "tengo 2010 toyota",
    "tengo 2015 yaris",
    "tengo 2012 honda civic",
    "tengo 2015 modelo sentra",
    "tengo 2010 de camioneta",
  ]) {
    assert.equal(tope(q), null, q);
  }
});

test("interpretar: «tengo como N» y la cifra seguida de «como máximo» son un tope", () => {
  for (const q of [
    "tengo como 1500",
    "tengo unos 1500",
    "solo tengo como unos 1500 para bocinas",
    "tengo mas o menos 1500",
    "bocinas 1500 como maximo",
    "bocinas 1500 maximo",
    "1500 de presupuesto",
  ]) {
    assert.deepEqual(tope(q), { campo: "precio", min: undefined, max: 1500 }, q);
  }
  // Ni una potencia, ni el mínimo de un rango, ni un código.
  for (const q of ["subwoofer 1000 watts maximo", "tengo como 500 watts"]) {
    assert.notEqual(tope(q)?.campo, "precio", q);
  }
  assert.deepEqual(tope("desde 500 maximo 1000"), tope("minimo 500 maximo 1000"));
});

test("interpretar: un tope dicho en negativo es un máximo, no un mínimo", () => {
  for (const q of [
    "bocinas que no sean de mas de 1500",
    "no me alcanza mas de 1500",
    "nada de mas de 1500",
    "nada arriba de 1500",
    "que no sobrepase 1500",
    "no podemos pasarnos de 1500",
    "sin exceder 1500",
    "que no sobrepase de los 1500",
    "que no vaya mas de 1500",
  ]) {
    assert.deepEqual(tope(q), { campo: "precio", min: undefined, max: 1500 }, q);
  }
  // Con coma no es una negación, y «no menos de» sigue siendo un mínimo.
  assert.deepEqual(tope("no, mas de 1500"), { campo: "precio", min: 1500, max: undefined });
  assert.deepEqual(tope("que no sea de menos de 1500"), {
    campo: "precio",
    min: 1500,
    max: undefined,
  });
});

test("interpretar: los años de un carro no son un rango de precio", () => {
  for (const q of [
    "civic de 2006 a 2011",
    "bocinas para corolla 2003 a 2008",
    "toyota hilux 2010-2015",
    "subwoofer para mazda 3 de 2014 a 2018",
    "mi carro es modelo 2000 a 2005",
  ]) {
    assert.equal(tope(q), null, q);
  }
  // Sin carro a la vista, o con «Q», sigue siendo un rango de precio.
  for (const q of [
    "de 1000 a 2000",
    "bocinas de 2000 a 2015 quetzales",
    "civic de q 1950 a q 2000",
  ]) {
    assert.equal(tope(q)?.campo, "precio", q);
  }
});

test("interpretar: tras «tengo», un año seguido de algo desconocido es el carro", () => {
  for (const resto of [
    ...["creta que radio le queda", "cr-v", "cx-5 quiero radio", "bt-50", "d-max", "hiace"],
    ...["grand i10", "grand vitara", "pick up", "sedan y quiero radio", "seltos", "mi corolla"],
  ]) {
    assert.equal(tope(`tengo 2015 ${resto}`), null, resto);
  }
});

test("interpretar: «N máximo de M» toma M, y «nada más que 2» no es un tope", () => {
  assert.equal(tope("planta 1500 maximo de 3000 quetzales")?.max, 3000);
  assert.equal(tope("subwoofer 1200 maximo de 2000")?.max, 2000);
  assert.equal(tope("nada mas que 2 bocinas"), null);
});

test("interpretar: más formas de un tope en negativo", () => {
  for (const q of [
    "no me alcanza para mas de 1500",
    "no me da para mas de 1500",
    "que no llegue a mas de 1500",
    "bocinas mas baratas que 1500",
    "algo mas barato de 1500",
  ]) {
    assert.deepEqual(tope(q), { campo: "precio", min: undefined, max: 1500 }, q);
  }
});

test("interpretar: «de mayor a menor precio» y «no muy barato» no piden lo barato", () => {
  for (const q of [
    "amplificadores de mayor a menor precio",
    "de mayor precio a menor precio",
    "subwoofer no muy barato pero bueno",
    "no quiero nada barato",
  ]) {
    // De mayor a menor es un orden, pero no es pedir lo barato.
    assert.notEqual(interpretar(q).orden, "precio_asc", q);
  }
});

const precioDe = (consulta: string) =>
  interpretar(normalizar(consulta)).restricciones.map((r) => [
    r.campo,
    r.min ?? null,
    r.max ?? null,
  ]);

test("interpretar: «tengo N máximo M» toma M como tope", () => {
  for (const c of [
    "tengo 1500 maximo 2000",
    "presupuesto 1500 maximo 2000",
    "solo tengo 1500 o maximo 2000",
    "tengo 1500 como maximo de 2000",
  ]) {
    assert.deepEqual(precioDe(c), [["precio", null, 2000]], c);
    assert.equal(interpretar(normalizar(c)).resto, "", c);
  }
  assert.deepEqual(precioDe("tengo 1500 maximo"), [["precio", null, 1500]]);
});

test("interpretar: «N quetzales» es un presupuesto y «bajo presupuesto» pide lo barato", () => {
  assert.deepEqual(precioDe("bocinas 650 quetzales"), [["precio", null, 650]]);
  assert.equal(interpretar("bocinas 650 quetzales").resto, "bocinas");
  assert.deepEqual(precioDe("500 quetzales como maximo"), [["precio", null, 500]]);
  assert.deepEqual(precioDe("menos de 500 quetzales"), [["precio", null, 500]]);
  assert.deepEqual(precioDe("500 a 1000 quetzales"), [["precio", 500, 1000]]);
  for (const c of [
    "radio de bajo presupuesto",
    "amplificador de poco presupuesto",
    "bocinas a bajo precio",
    "presupuesto bajo para bocinas",
  ]) {
    const i = interpretar(c);
    assert.equal(i.orden, "precio_asc", c);
    assert.doesNotMatch(i.resto, /\b(bajo|poco)\b/, c);
  }
  // Con una cifra detrás, «presupuesto» sigue siendo el presupuesto.
  assert.deepEqual(precioDe("bajo presupuesto 1500"), [["precio", null, 1500]]);
});

test("interpretar: «no necesito el más barato» no ordena y «del más caro al más barato» sí", () => {
  for (const c of [
    "no necesito el mas barato",
    "no quiero unas bocinas baratas",
    "no tiene que ser barato",
    "no busco bocinas baratas",
    "nada de bocinas baratas",
    "no quiero nada barato",
  ]) {
    const i = interpretar(c);
    assert.equal(i.orden, null, c);
    assert.doesNotMatch(i.resto, /barat/, c);
  }
  for (const c of [
    "del mas caro al mas barato",
    "bocinas de caro a barato",
    "de mayor a menor precio",
  ]) {
    assert.equal(interpretar(c).orden, "precio_desc", c);
  }
  for (const c of [
    "no tan caras",
    "no tiene algo mas barato",
    "no tengo mucho dinero, algo barato",
    "del mas barato al mas caro",
    "de menor a mayor precio",
  ]) {
    assert.equal(interpretar(c).orden, "precio_asc", c);
  }
});

test("interpretar: «de 500 en adelante» es un mínimo, no «menos de 500»", () => {
  for (const c of [
    "lo mas economico de 500 en adelante",
    "mas baratas de 500 para arriba",
    "lo mas barato de 500 o mas",
  ]) {
    assert.deepEqual(precioDe(c), [["precio", 500, null]], c);
  }
});

test("interpretar: «nada arriba de 4 canales» es un máximo", () => {
  assert.deepEqual(precioDe("nada arriba de 4 canales"), [["canales", null, 4]]);
  assert.deepEqual(precioDe("nada de mas de 2 canales"), [["canales", null, 2]]);
  assert.deepEqual(precioDe("nada arriba de 6 pulgadas"), [["pulgadas", null, 6]]);
  // «nada más de 2 canales» es «solo de 2 canales».
  assert.deepEqual(precioDe("nada mas de 2 canales"), []);
  assert.match(interpretar("amplificador nada mas de 2 canales").resto, /\b2ch\b/);
});

test("interpretar: lo negado excluye marcas; medidas, din y caja no filtran nada", () => {
  for (const c of [
    "bocinas no memphis",
    "bocinas sin memphis",
    "bocinas menos memphis",
    "bocinas que no sean memphis",
    "bocinas excepto memphis",
    "no quiero memphis",
  ]) {
    assert.doesNotMatch(interpretar(c).resto, /memphis/, c);
    assert.ok(interpretar(c).aplicados.includes("Sin Memphis"), c);
  }
  // Una medida, un din o la caja negados no se aplican ni excluyen nada.
  for (const [c, resto] of [
    ["bocinas no de 6.5", "bocinas"],
    ["bocinas sin 12 pulgadas", "bocinas"],
    ["bocinas no 6x9", "bocinas"],
    ["radio no 2 din", "radio"],
    ["subwoofer sin caja", "subwoofer"],
    ["subwoofer no quiero caja", "subwoofer"],
  ]) {
    const i = interpretar(normalizar(c));
    assert.equal(i.resto, resto, c);
    assert.deepEqual(i.restricciones, [], c);
    assert.deepEqual(i.sin, { marcas: [], otros: true }, c);
    assert.deepEqual(i.aplicados, [], c);
  }
  // «menos de 12» y «sin 2 vías» tampoco excluyen.
  for (const c of ["subwoofers menos de 12", "bocinas sin 2 vias"]) {
    assert.deepEqual(interpretar(c).sin, { marcas: [], otros: false }, c);
  }
  // Preguntar o confirmar no es negar.
  for (const c of ["no tienen memphis", "no, memphis", "no mas memphis", "al menos memphis"]) {
    assert.match(interpretar(c).resto, /memphis/, c);
  }
  assert.deepEqual(precioDe("subwoofer menos de 1000"), [["precio", null, 1000]]);
});

test("interpretar: «tengo 2000 efectivo» es un presupuesto", () => {
  for (const c of [
    "tengo 2000 efectivo",
    "tengo 2000 total",
    "tengo 2000 al contado",
    "tengo 2000 de contado",
    "tengo 2000 en efectivo",
  ]) {
    assert.deepEqual(precioDe(c), [["precio", null, 2000]], c);
    assert.equal(interpretar(c).resto, "", c);
  }
});

test("interpretar: «no 4» (número), «o no» y «de mayor a menor potencia» no son eso", () => {
  for (const c of [
    "kit de instalacion no 4",
    "tienen o no kbt",
    "por que no pioneer",
    "porque no memphis",
    "como no memphis",
    "tienen focal y si no jbl",
  ]) {
    assert.deepEqual(interpretar(c).sin, { marcas: [], otros: false }, c);
  }
  for (const c of [
    "amplificadores de mayor a menor potencia",
    "subwoofers de menor a mayor tamano",
  ]) {
    assert.equal(interpretar(c).orden, null, c);
  }
});

test("interpretar: una lista negada excluye todas sus marcas", () => {
  for (const [c, marcas] of [
    ["que no sean memphis o rockford", ["Memphis", "Rockford Fosgate"]],
    ["bocinas sin pioneer ni jbl", ["Pioneer", "JBL"]],
    ["bocinas sin memphis y rockford fosgate", ["Memphis", "Rockford Fosgate"]],
    ["bocinas no memphis, kbt ni jbl", ["Memphis", "KBT", "JBL"]],
    ["bocinas nada de memphis", ["Memphis"]],
    ["pero nada de focal", ["Focal"]],
    ["subwoofers no rokford", ["Rockford Fosgate"]],
    ["bocinas sin mempis", ["Memphis"]],
    ["bocinas cualquier otra marca menos kbt", ["KBT"]],
  ] as const) {
    assert.deepEqual(interpretar(normalizar(c)).sin.marcas, marcas, c);
  }
  assert.equal(interpretar("cualquier marca menos memphis").resto, "");
  // Con coma y nada que la una a una lista, «jbl» es lo que sí quiere.
  assert.deepEqual(interpretar("no quiero memphis, jbl mejor").sin.marcas, ["Memphis"]);
});

test("interpretar: «500 quetzales mínimo» es un piso, no un tope", () => {
  for (const c of [
    "500 quetzales minimo",
    "500 quetzales como minimo",
    "que no bajen de 500 quetzales",
    "800 quetzales en delante",
    "500 quetzales o mas",
    "500 quetzales y mas",
    "1500 minimo",
  ]) {
    const r = interpretar(normalizar(c)).restricciones;
    assert.equal(r.length, 1, c);
    assert.ok(r[0].min !== undefined && r[0].max === undefined, c);
    // «que» es palabra vacía: puede quedar, no se busca.
    assert.equal(interpretar(normalizar(c)).resto.replace("que", "").trim(), "", c);
  }
  assert.deepEqual(precioDe("500 quetzales"), [["precio", null, 500]]);
  assert.deepEqual(precioDe("500 minimo 1000 maximo"), [["precio", 500, 1000]]);
});

test("interpretar: el «no» de otra cosa no anula «el más barato»", () => {
  for (const c of [
    "no ocupo caja solo el sub mas barato",
    "no necesito mucha potencia las mas baratas",
    "no quiero nada caro quiero algo barato",
  ]) {
    assert.equal(interpretar(c).orden, "precio_asc", c);
  }
  for (const c of ["no es necesario que sea el mas barato", "no quiero algo barato"]) {
    assert.equal(interpretar(c).orden, null, c);
  }
});

test("interpretar: un año «en adelante» habla del carro, no del precio", () => {
  for (const c of [
    "bocinas 2015 en adelante",
    "bocinas para mi civic, 2010 en adelante",
    "civic 2012 en delante",
  ]) {
    assert.deepEqual(precioDe(c), [], c);
  }
  assert.deepEqual(precioDe("bocinas de Q 2000 en adelante"), [["precio", 2000, null]]);
  assert.deepEqual(precioDe("mas baratas de 2000 en adelante"), [["precio", 2000, null]]);
  assert.deepEqual(precioDe("bocinas de 1500 en adelante"), [["precio", 1500, null]]);
});

test("interpretar: presupuestos que se leían al revés o no daban nada", () => {
  assert.deepEqual(precioDe("bocinas que no cuesten mas de 800 ni menos de 300"), [
    ["precio", null, 800],
    ["precio", 300, null],
  ]);
  assert.deepEqual(precioDe("subwoofer no inferior a 500 watts"), [["potencia", 500, null]]);
  for (const c of ["tengo 1500 pero puedo llegar hasta 2000", "tengo 1500 y puedo subir a 2000"]) {
    assert.deepEqual(precioDe(c), [["precio", null, 2000]], c);
    assert.equal(interpretar(c).resto, "", c);
  }
  for (const [c, tope] of [
    ["tengo un presupuesto bajo como 800", 800],
    ["bajo presupuesto de 800", 800],
    ["presupuesto limitado de unos 1500", 1500],
  ] as const) {
    assert.deepEqual(precioDe(c), [["precio", null, tope]], c);
    assert.doesNotMatch(interpretar(c).resto, /\b(bajo|presupuesto|limitado)\b/, c);
  }
});

test("interpretar: «subwoofers menos de 12» es un tope de tamaño", () => {
  assert.deepEqual(precioDe("subwoofers menos de 12"), [["pulgadas", null, 12]]);
  assert.deepEqual(precioDe("bocinas hasta 8"), [["pulgadas", null, 8]]);
  assert.deepEqual(precioDe("subwoofer mas de 8"), [["pulgadas", 8, null]]);
  assert.equal(interpretar("subwoofers menos de 12").resto, "subwoofers");
  // Sin nombrar algo que se mida en pulgadas, o con vías o canales, no.
  for (const c of [
    "menos de 12",
    "amplificador menos de 4",
    "bocinas menos de 3 vias",
    "bocinas hasta 6 pagos",
  ]) {
    assert.deepEqual(precioDe(c), [], c);
  }
  assert.deepEqual(precioDe("subwoofers menos de 1000"), [["precio", null, 1000]]);
});

test("interpretar: «pero» suelto no se busca", () => {
  const i = interpretar("pero nada de focal");
  assert.deepEqual(i.sin.marcas, ["Focal"]);
});

test("interpretar: «2000 o más» es un piso de precio aunque parezca un año", () => {
  for (const c of [
    "bocinas 2000 o mas",
    "bocinas 2000 para arriba",
    "de 2000 para arriba",
    "radios 2000 o mas",
  ]) {
    assert.deepEqual(precioDe(c), [["precio", 2000, null]], c);
  }
  assert.deepEqual(precioDe("civic 2015 en adelante"), []);
});

test("interpretar: «más de 4 bocinas» o «de 10 personas» no es un tamaño", () => {
  for (const c of [
    "amplificador para mas de 4 bocinas",
    "ecualizador para mas de 4 bocinas",
    "cable para mas de 3 bocinas",
    "bocinas para una fiesta de mas de 10 personas",
    "bocinas para un bus de mas de 15 pasajeros",
  ]) {
    assert.deepEqual(precioDe(c), [], c);
  }
  assert.deepEqual(precioDe("bocinas de mas de 6"), [["pulgadas", 6, null]]);
  assert.deepEqual(precioDe("subwoofers menos de 12 memphis"), [["pulgadas", null, 12]]);
});

test("interpretar: «nada que no sea X» pide X, no lo excluye", () => {
  for (const [c, marca] of [
    ["no quiero nada que no sea pioneer", "pioneer"],
    ["nada que no sea jbl", "jbl"],
    ["no quiero otra marca que no sea memphis", "memphis"],
  ]) {
    const i = interpretar(c);
    assert.deepEqual(i.sin.marcas, [], c);
    assert.equal(i.resto, marca, c);
  }
  assert.deepEqual(interpretar("bocinas que no sea memphis").sin.marcas, ["Memphis"]);
});

test("interpretar: preguntar el precio no convierte el año del carro en precio", () => {
  for (const c of [
    "cuanto cuesta un radio 2015 en adelante",
    "cuanto vale una pantalla 2012 en adelante",
  ]) {
    assert.deepEqual(precioDe(c), [], c);
  }
  assert.deepEqual(precioDe("quiero un radio 2015 en adelante, presupuesto 1500"), [
    ["precio", null, 1500],
  ]);
  for (const c of [
    "presupuesto de 2000 en adelante",
    "que cueste de 2000 en adelante",
    "precio de 2000 en adelante",
  ]) {
    assert.deepEqual(precioDe(c), [["precio", 2000, null]], c);
  }
});
