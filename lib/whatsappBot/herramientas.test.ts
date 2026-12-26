// Las herramientas del bot contra la copia fija del catálogo y de la guía
// (pruebas/datos.ts), como lib/chat/conversaciones.test.ts: se comprueban
// cualidades de lo que sale —marca, categoría, uso, formato— y no skus, que
// cambian con el libro.
import test from "node:test";
import assert from "node:assert/strict";

import { MARCAS, PRODUCTOS_ACTIVOS, TODOS_LOS_PRODUCTOS, VEHICULOS } from "../../pruebas/datos.ts";
import { perteneceACategoria } from "../catalog/categorias.ts";
import { ORDEN_MARCAS, ordenarMarcas } from "../catalog/marcas.ts";
import { armarContextoBot, cargarContextoBot } from "./catalogo.ts";
import { ejecutarHerramienta, fonetica, HERRAMIENTAS, resolverMarca } from "./herramientas.ts";
import { preciosEnTexto } from "./seguridad.ts";

const ctx = armarContextoBot(TODOS_LOS_PRODUCTOS, VEHICULOS, MARCAS);
const activos = PRODUCTOS_ACTIVOS;
const porSku = new Map(activos.map((p) => [p.sku, p]));

interface ProductoSalida {
  sku: string;
  nombre: string;
  marca: string;
  categoria: string;
  precio: string;
  disponibilidad: string;
  url: string;
}

async function correr(nombre: string, input: unknown) {
  const r = await ejecutarHerramienta(nombre, input, ctx);
  return { ...r, json: JSON.parse(r.resultado) as Record<string, unknown> };
}

interface Busqueda {
  consulta: string;
  categoria: string | null;
  marca: string | null;
  uso: string | null;
  precio_max_q: number | null;
  solo_disponibles: boolean | null;
}

const BUSQUEDA_VACIA: Busqueda = {
  consulta: "",
  categoria: null,
  marca: null,
  uso: null,
  precio_max_q: null,
  solo_disponibles: null,
};

function busqueda(campos: Partial<Busqueda>) {
  return correr("buscar_productos", { ...BUSQUEDA_VACIA, ...campos });
}

/** Los centavos que muestra el resultado, sin repetir, ordenados. */
function centavosMostrados(resultado: string): number[] {
  return [...new Set(preciosEnTexto(resultado))].sort((a, b) => a - b);
}

function sinRepetir(precios: number[]): number[] {
  return [...new Set(precios)].sort((a, b) => a - b);
}

test("las herramientas son estrictas y piden todos sus campos", () => {
  const nombres = HERRAMIENTAS.map((h) => h.name);
  assert.deepEqual(nombres, [
    "buscar_productos",
    "ver_producto",
    "listar_marcas",
    "compatibilidad_vehiculo",
    "pasar_a_byron",
  ]);
  for (const h of HERRAMIENTAS) {
    assert.equal(h.strict, true, h.name);
    assert.ok(h.description && h.description.length > 40, h.name);
    const schema = h.input_schema as {
      additionalProperties?: boolean;
      properties?: Record<string, unknown>;
      required?: string[];
    };
    assert.equal(schema.additionalProperties, false, h.name);
    assert.deepEqual(
      [...(schema.required ?? [])].sort(),
      Object.keys(schema.properties ?? {}).sort(),
      h.name,
    );
  }
});

// La API rechaza con 400 la petición ENTERA si un campo junta `enum` con una
// lista de tipos (`type: ["string", "null"]`): el bot no contestaba nada. Lo
// encontró bot:evaluar con Claude real; el cliente simulado no valida schemas.
test("ningún campo de las herramientas junta enum con una lista de tipos", () => {
  const revisar = (nodo: unknown, ruta: string): void => {
    if (nodo === null || typeof nodo !== "object") return;
    const { type, enum: valores } = nodo as { type?: unknown; enum?: unknown };
    assert.ok(!(Array.isArray(valores) && Array.isArray(type)), ruta);
    for (const [clave, hijo] of Object.entries(nodo)) revisar(hijo, `${ruta}.${clave}`);
  };
  for (const h of HERRAMIENTAS) revisar(h.input_schema, h.name);
});

test("buscar_productos: subwoofer de una marca → solo esa marca y solo subwoofers", async () => {
  const r = await busqueda({ consulta: "subwoofer", marca: "memphis" });
  const productos = r.json.productos as ProductoSalida[];
  assert.ok(productos.length > 0);
  assert.ok(productos.length <= 10);
  for (const p of productos) {
    assert.equal(p.marca, "Memphis", p.sku);
    assert.ok(perteneceACategoria(porSku.get(p.sku)!, "Subwoofers"), p.sku);
  }
});

// Marca que Sonoro no maneja (spec, decisión de Byron): no se devuelve cero,
// sino la misma búsqueda sin la marca, y se dice. Kicker no está en el catálogo.
test("buscar_productos: una marca que Sonoro no maneja → alternativas sin esa marca", async () => {
  assert.ok(!activos.some((p) => /kicker/i.test(p.marca)));
  const r = await busqueda({ consulta: "subwoofer", categoria: "Subwoofers", marca: "Kicker" });
  const productos = r.json.productos as ProductoSalida[];
  assert.ok(productos.length > 0);
  assert.ok(productos.length <= 10);
  for (const p of productos) {
    assert.ok(perteneceACategoria(porSku.get(p.sku)!, "Subwoofers"), p.sku);
    assert.doesNotMatch(p.marca, /kicker/i);
  }
  assert.equal(r.json.marcaNoManejada, "Kicker");
  assert.equal(
    r.json.aviso,
    "Sonoro no maneja la marca «Kicker». Estos son productos de las marcas que sí maneja con lo demás que pidió.",
  );
  assert.equal((r.json.filtros as { marca?: string }).marca, undefined);
  // Los precios cubren las alternativas mostradas, con las más económicas.
  const mostrados = [...productos, ...((r.json.masEconomicos ?? []) as ProductoSalida[])];
  assert.deepEqual(
    sinRepetir(r.preciosProducto),
    sinRepetir(mostrados.map((p) => preciosEnTexto(p.precio)[0])),
  );
});

test("buscar_productos: una marca desconocida corta tampoco es error", async () => {
  const r = await busqueda({ consulta: "amplificador", marca: "xyz" });
  assert.equal(r.json.error, undefined);
  assert.equal(r.json.marcaNoManejada, "xyz");
  assert.ok((r.json.productos as ProductoSalida[]).length > 0);
});

test("buscar_productos: sin alternativas, el aviso lista las marcas que sí maneja", async () => {
  const r = await busqueda({ consulta: "zzqqxxww", marca: "Kicker" });
  assert.equal(r.json.total, 0);
  assert.equal(r.json.marcaNoManejada, "Kicker");
  assert.match(String(r.json.aviso), /^Sonoro no maneja la marca «Kicker»\..*Memphis/);
});

test("buscar_productos: un error de escritura de una marca real se toma como ella", async () => {
  for (const [escrita, marca] of [
    ["Rockfort", "Rockford Fosgate"],
    ["Cervin Vega", "Cerwin Vega"],
    ["memhpis", "Memphis"],
    // Equivalencias de sonido (decisión de Byron): ph/f, qu/k/c, c/s, v/b…
    ["memfis", "Memphis"],
    ["roquford", "Rockford Fosgate"],
    ["serwin vega", "Cerwin Vega"],
    ["sound squins", "SoundSkins"],
    ["saundskins", "SoundSkins"],
  ]) {
    const r = await busqueda({ consulta: "", marca: escrita });
    const productos = r.json.productos as ProductoSalida[];
    assert.ok(productos.length > 0, escrita);
    for (const p of productos) assert.equal(p.marca, marca, escrita);
    assert.equal(r.json.aviso, `Quizá quiso decir «${marca}».`, escrita);
    assert.equal(r.json.marcaNoManejada, undefined, escrita);
  }
});

test("buscar_productos: «kicker» no se vuelve una marca por las equivalencias de sonido", async () => {
  const r = await busqueda({ consulta: "subwoofer", marca: "kicker" });
  assert.equal(r.json.marcaNoManejada, "kicker");
});

test("buscar_productos: cada marca del catálogo escrita tal cual, sin aviso", async () => {
  for (const marca of new Set(activos.map((p) => p.marca))) {
    const r = await busqueda({ consulta: "", marca });
    const productos = r.json.productos as ProductoSalida[];
    assert.ok(productos.length > 0, marca);
    for (const p of productos) assert.equal(p.marca, marca);
    assert.equal(r.json.aviso, undefined, marca);
    assert.equal(r.json.marcaNoManejada, undefined, marca);
  }
});

test("buscar_productos: una marca vacía o solo puntuación no filtra", async () => {
  for (const marca of ["---", "  ", ""]) {
    const r = await busqueda({ consulta: "subwoofer", marca });
    assert.ok((r.json.productos as ProductoSalida[]).length > 0, JSON.stringify(marca));
    assert.equal(r.json.marcaNoManejada, undefined);
    assert.equal(r.json.aviso, undefined);
    assert.equal((r.json.filtros as { marca?: string }).marca, undefined);
  }
  // Sin consulta y con solo esa «marca», no hay ningún filtro: error.
  assert.ok((await busqueda({ consulta: "", marca: "---" })).json.error);
});

test("resolverMarca: prefijo o error de escritura que calza con varias → ambigua", () => {
  const marcas = ["Alpha Uno", "Alpine", "Sonix", "Sonox"];
  assert.deepEqual(resolverMarca("alp", marcas), { tipo: "ambigua" });
  assert.deepEqual(resolverMarca("alpi", marcas), { tipo: "marca", marca: "Alpine", quiza: false });
  assert.deepEqual(resolverMarca("sonux", marcas), { tipo: "ambigua" });
  assert.deepEqual(resolverMarca("Alpha Uno", marcas), {
    tipo: "marca",
    marca: "Alpha Uno",
    quiza: false,
  });
  assert.deepEqual(resolverMarca("zzzz", marcas), { tipo: "ninguna" });
});

test("fonetica: equivalencias de sonido del español", () => {
  assert.equal(fonetica("memphis"), fonetica("memfis"));
  assert.equal(fonetica("rockford"), fonetica("roquford"));
  assert.equal(fonetica("cerwin"), fonetica("serwin"));
  assert.equal(fonetica("vega"), fonetica("bega"));
  assert.equal(fonetica("zona"), fonetica("sona"));
  assert.equal(fonetica("hola"), fonetica("ola"));
  assert.equal(fonetica("rolly"), fonetica("roli"));
  assert.notEqual(fonetica("chico"), fonetica("cico"));
});

test("buscar_productos: «jbl» sigue siendo JBL, sin aviso", async () => {
  const r = await busqueda({ consulta: "", marca: "jbl" });
  const productos = r.json.productos as ProductoSalida[];
  assert.ok(productos.length > 0);
  for (const p of productos) assert.equal(p.marca, "JBL");
  assert.equal(r.json.aviso, undefined);
});

test("buscar_productos: la marca se reconoce por su primera palabra o un prefijo", async () => {
  for (const [escrita, marca] of [
    ["rockford", "Rockford Fosgate"],
    ["Cerwin", "Cerwin Vega"],
    ["fosgate", "Rockford Fosgate"],
    ["cerwin-vega", "Cerwin Vega"],
  ]) {
    const r = await busqueda({ consulta: "", marca: escrita });
    const productos = r.json.productos as ProductoSalida[];
    assert.ok(productos.length > 0, escrita);
    for (const p of productos) assert.equal(p.marca, marca, escrita);
    assert.equal((r.json.filtros as { marca: string }).marca, marca);
  }
});

test("buscar_productos: la categoría acepta las palabras de sinonimos.ts", async () => {
  for (const [escrita, categoria] of [
    ["radios", "Receptores"],
    ["subs", "Subwoofers"],
    ["parlantes", "Bocinas"],
    ["receptores", "Receptores"],
    ["bocina", "Bocinas"],
  ]) {
    const r = await busqueda({ consulta: "", categoria: escrita });
    const productos = r.json.productos as ProductoSalida[];
    assert.ok(productos.length > 0, escrita);
    for (const p of productos)
      assert.ok(perteneceACategoria(porSku.get(p.sku)!, categoria), escrita);
  }
  const r = await busqueda({ consulta: "", categoria: "constructor" });
  assert.equal(r.json.total, 0);
});

test("buscar_productos: una consulta de más de 300 caracteres se recorta y se busca", async () => {
  const r = await busqueda({ consulta: "subwoofer " + "x".repeat(4000) });
  assert.equal(r.json.error, undefined);
  assert.ok(Array.isArray(r.json.productos));
});

test("buscar_productos: «radio 1 din» → todos los receptores 1 DIN activos", async () => {
  const r = await busqueda({ consulta: "radio 1 din" });
  const productos = r.json.productos as ProductoSalida[];
  const esperados = activos.filter(
    (p) =>
      p.categoria === "Receptores" &&
      p.atributos?.formato === "1-din" &&
      p.disponibilidad !== "agotado",
  );
  assert.ok(esperados.length > 0);
  const skus = new Set(productos.map((p) => p.sku));
  for (const p of esperados) assert.ok(skus.has(p.sku), p.sku);
});

test("buscar_productos: bocinas marinas → todas con uso marino", async () => {
  const r = await busqueda({ consulta: "bocinas", uso: "marino" });
  const productos = r.json.productos as ProductoSalida[];
  assert.ok(productos.length > 0);
  for (const p of productos) assert.ok(porSku.get(p.sku)!.uso?.includes("marino"), p.sku);
});

test("buscar_productos: no ofrece agotados, y respeta precio y disponibilidad", async () => {
  const r = await busqueda({ consulta: "bocinas", precio_max_q: 1000, solo_disponibles: true });
  const productos = r.json.productos as ProductoSalida[];
  assert.ok(productos.length > 0);
  for (const p of productos) {
    const original = porSku.get(p.sku)!;
    assert.equal(original.disponibilidad, "disponible", p.sku);
    assert.ok(original.precioCents <= 100000, p.sku);
  }
  const todas = await busqueda({ consulta: "subwoofer" });
  for (const p of todas.json.productos as ProductoSalida[]) {
    assert.notEqual(porSku.get(p.sku)!.disponibilidad, "agotado", p.sku);
  }
});

test("buscar_productos: consulta vacía con un filtro lista por relevancia", async () => {
  const r = await busqueda({ categoria: "Amplificadores" });
  const productos = r.json.productos as ProductoSalida[];
  assert.ok(productos.length > 0);
  for (const p of productos) {
    assert.ok(perteneceACategoria(porSku.get(p.sku)!, "Amplificadores"), p.sku);
  }
  assert.ok((r.json.total as number) >= productos.length);
});

test("buscar_productos: sin consulta ni filtros → error", async () => {
  const r = await busqueda({});
  assert.ok(r.json.error);
  assert.deepEqual(r.precios, []);
});

test("ver_producto: la ficha completa por código, sin importar mayúsculas", async () => {
  const conAntes = activos.find((p) => p.precioAntesCents !== undefined) ?? activos[0];
  const r = await correr("ver_producto", { sku: `  ${conAntes.sku.toLowerCase()} ` });
  assert.equal(r.json.sku, conAntes.sku);
  assert.ok(Array.isArray(r.json.ficha));
  assert.equal((r.json.ficha as unknown[]).length, conAntes.specsFicha.length);
  assert.ok(String(r.json.url).endsWith(`/producto/${conAntes.slug}`));
  assert.ok(r.precios.includes(conAntes.precioCents));
  assert.deepEqual(r.preciosProducto, [conAntes.precioCents]);
  if (conAntes.precioAntesCents !== undefined) {
    assert.ok(r.precios.includes(conAntes.precioAntesCents));
  }
});

test("ver_producto: un código que no existe → error y sin precios", async () => {
  const r = await correr("ver_producto", { sku: "NO-EXISTE" });
  assert.ok(r.json.error);
  assert.deepEqual(r.precios, []);
  assert.equal(r.esError, true);
  const bien = await correr("listar_marcas", { categoria: null });
  assert.equal(bien.esError, undefined);
});

test("listar_marcas: exactamente las marcas con subwoofers activos, en ORDEN_MARCAS", async () => {
  const r = await correr("listar_marcas", { categoria: "Subwoofers" });
  const nombres = (r.json.marcas as { nombre: string }[]).map((m) => m.nombre);
  const conSubs = new Set(
    activos.filter((p) => perteneceACategoria(p, "Subwoofers")).map((p) => p.marca),
  );
  const esperadas = ordenarMarcas(MARCAS.filter((m) => conSubs.has(m.nombre))).map((m) => m.nombre);
  assert.ok(esperadas.length > 1);
  assert.deepEqual(nombres, esperadas);
  // Y el orden es el del negocio: Memphis, la primera de ORDEN_MARCAS, abre.
  if (conSubs.has("Memphis")) assert.equal(nombres[0], "Memphis");
  assert.equal(ORDEN_MARCAS[0], "memphis");
  assert.deepEqual(r.precios, []);
});

test("listar_marcas: sin categoría, todas", async () => {
  const r = await correr("listar_marcas", { categoria: null });
  assert.equal((r.json.marcas as unknown[]).length, MARCAS.length);
});

test("compatibilidad_vehiculo: «corolla 2012» → grupos de bocinas", async () => {
  const r = await correr("compatibilidad_vehiculo", { texto: "corolla 2012" });
  const grupos = r.json.bocinas as { ubicacion: string; productos: unknown[] }[];
  assert.ok(Array.isArray(grupos) && grupos.length > 0);
  assert.ok(grupos.some((g) => g.productos.length > 0));
  for (const g of grupos) assert.ok(g.productos.length <= 8);
  assert.ok((r.json.receptores as unknown[]).length <= 8);
  assert.ok(r.precios.length > 0);
});

test("compatibilidad_vehiculo: lo que no entra en la lista va en tambienCaben", async () => {
  const r = await correr("compatibilidad_vehiculo", { texto: "Honda Civic 2010" });
  const mostrados = (r.json.receptores as { sku: string }[]).map((x) => x.sku);
  const demas = r.json.tambienCaben as { sku: string; estado: string }[];
  const resto = demas.map((x) => x.sku);
  assert.ok(demas.every((x) => x.estado));
  assert.ok(resto.length > 0);
  assert.equal(mostrados.length + resto.length, r.json.totalReceptores);
  assert.ok([...mostrados, ...resto].includes("MVH-S235BT"));
  type Grupo = { total: number; productos: unknown[]; tambienCaben: unknown[] };
  for (const g of r.json.bocinas as Grupo[]) {
    assert.equal(g.productos.length + g.tambienCaben.length, g.total);
  }
});

test("buscar_productos: con más resultados de los que caben, trae los más económicos", async () => {
  const r = await busqueda({ consulta: "", categoria: "Subwoofers" });
  const menor = Math.min(
    ...activos
      .filter((p) => perteneceACategoria(p, "Subwoofers") && p.disponibilidad !== "agotado")
      .map((p) => p.precioCents),
  );
  const baratos = r.json.masEconomicos as ProductoSalida[];
  assert.equal(baratos.length, 3);
  assert.equal(porSku.get(baratos[0].sku)!.precioCents, menor);
  // Si todo cabe en la lista, no hace falta.
  const una = await busqueda({ consulta: "", categoria: "Subwoofers", marca: "Pioneer" });
  assert.equal(una.json.masEconomicos, undefined);
});

test("compatibilidad_vehiculo: «mazda 3» → falta el año, con opciones", async () => {
  const r = await correr("compatibilidad_vehiculo", { texto: "mazda 3" });
  assert.equal(r.json.falta, "año");
  assert.ok((r.json.opciones as unknown[]).length > 0);
  assert.deepEqual(r.precios, []);
});

test("compatibilidad_vehiculo: una ubicación sin bocinas de su medida lo dice", async () => {
  const r = await correr("compatibilidad_vehiculo", { texto: "Mazda 3 2012" });
  const grupos = r.json.bocinas as { total: number; medidas: string[]; sinProductos?: string }[];
  const vacios = grupos.filter((g) => g.total === 0);
  assert.ok(vacios.length > 0);
  for (const g of grupos) assert.equal(g.sinProductos !== undefined, g.total === 0);
  assert.ok(vacios[0].sinProductos!.includes(vacios[0].medidas[0]));
});

test("compatibilidad_vehiculo: la versión escrita elige el vehículo", async () => {
  const conVersion = ctx.datosVehiculos.vehiculos.find(
    (v) => v.version !== null && !/^\d+$/.test(v.modelo),
  );
  assert.ok(conVersion);
  const base = `${conVersion.marca} ${conVersion.modelo} ${conVersion.desde}`;
  const sinVersion = await correr("compatibilidad_vehiculo", { texto: base });
  assert.equal(sinVersion.json.falta, "versión");
  assert.ok((sinVersion.json.opciones as string[]).includes(conVersion.version!));
  const conTodo = await correr("compatibilidad_vehiculo", {
    texto: `${base} ${conVersion.version}`,
  });
  assert.equal(conTodo.json.falta, undefined);
  assert.ok(Array.isArray(conTodo.json.bocinas));
});

test("compatibilidad_vehiculo: un vehículo que la guía no trae → noEstaEnLaGuia", async () => {
  const r = await correr("compatibilidad_vehiculo", { texto: "lancha yamaha" });
  assert.equal(r.json.noEstaEnLaGuia, true);
});

test("entradas raras no lanzan y devuelven error o vacío", async () => {
  const largo = "subwoofer ".repeat(400);
  const casos: [string, unknown][] = [
    ["buscar_productos", { ...BUSQUEDA_VACIA, consulta: largo }],
    ["buscar_productos", { ...BUSQUEDA_VACIA, consulta: "constructor __proto__" }],
    ["buscar_productos", { ...BUSQUEDA_VACIA, consulta: "x", marca: "__proto__" }],
    ["buscar_productos", { ...BUSQUEDA_VACIA, consulta: "x", categoria: "constructor" }],
    ["buscar_productos", { consulta: 5 }],
    ["buscar_productos", null],
    ["buscar_productos", "texto"],
    ["ver_producto", { sku: "constructor" }],
    ["ver_producto", {}],
    ["listar_marcas", { categoria: "__proto__" }],
    ["compatibilidad_vehiculo", { texto: largo }],
    ["compatibilidad_vehiculo", { texto: "constructor __proto__" }],
    ["pasar_a_byron", { motivo: "x" }],
    ["constructor", {}],
    ["__proto__", {}],
  ];
  for (const [nombre, input] of casos) {
    const r = await ejecutarHerramienta(nombre, input, ctx);
    assert.equal(typeof r.resultado, "string", nombre);
    JSON.parse(r.resultado);
  }
  const malo = await ejecutarHerramienta("no_existe", {}, ctx);
  assert.ok(JSON.parse(malo.resultado).error);
  assert.deepEqual(malo.precios, []);
  const byron = await ejecutarHerramienta("pasar_a_byron", { motivo: "x" }, ctx);
  assert.ok(JSON.parse(byron.resultado).error);
});

/** Los centavos de cada campo `precio` (precio de producto) del resultado. */
function preciosDeProducto(valor: unknown, acumulado: number[] = []): number[] {
  if (Array.isArray(valor)) for (const v of valor) preciosDeProducto(v, acumulado);
  else if (valor && typeof valor === "object") {
    for (const [clave, v] of Object.entries(valor)) {
      if (clave === "precio" && typeof v === "string") acumulado.push(...preciosEnTexto(v));
      else preciosDeProducto(v, acumulado);
    }
  }
  return acumulado;
}

test("precios y preciosProducto coinciden con lo que muestra cada resultado", async () => {
  const casos: [string, unknown][] = [
    ["buscar_productos", { ...BUSQUEDA_VACIA, consulta: "subwoofer 12" }],
    ["buscar_productos", { ...BUSQUEDA_VACIA, consulta: "amplificador", marca: "memphis" }],
    ["buscar_productos", { ...BUSQUEDA_VACIA, consulta: "bocinas", precio_max_q: 1234.5 }],
    ["buscar_productos", { ...BUSQUEDA_VACIA, consulta: "subwoofer menos de 2000" }],
    ["ver_producto", { sku: activos[0].sku }],
    ["compatibilidad_vehiculo", { texto: "corolla 2012" }],
    ["compatibilidad_vehiculo", { texto: "civic 2010" }],
  ];
  const conAntes = activos.find((p) => p.precioAntesCents !== undefined);
  if (conAntes) casos.push(["ver_producto", { sku: conAntes.sku }]);
  for (const [nombre, input] of casos) {
    const r = await ejecutarHerramienta(nombre, input, ctx);
    assert.ok(r.preciosProducto.length > 0, nombre);
    assert.deepEqual(sinRepetir(r.precios), centavosMostrados(r.resultado), nombre);
    assert.deepEqual(
      sinRepetir(r.preciosProducto),
      sinRepetir(preciosDeProducto(JSON.parse(r.resultado))),
      nombre,
    );
    for (const x of r.preciosProducto) assert.ok(r.precios.includes(x), nombre);
  }
  // El tope de la búsqueda se muestra, pero no es el precio de un producto.
  const tope = await busqueda({ consulta: "bocinas", precio_max_q: 1234.5 });
  assert.ok(tope.precios.includes(123450));
  assert.ok(!tope.preciosProducto.includes(123450));
});

test("cargarContextoBot lee los datos publicados y se memoriza", async () => {
  assert.equal(await cargarContextoBot(), await cargarContextoBot());
});

test("compatibilidad_vehiculo: cada versión de la guía, escrita tal cual, se reconoce", async () => {
  const filas = ctx.datosVehiculos.vehiculos;
  const vistos = new Set<string>();
  const fallos: string[] = [];
  for (const v of filas) {
    for (let anio = v.desde; anio <= v.hasta; anio += 1) {
      const carro = `${v.marca} ${v.modelo} ${anio}`;
      if (vistos.has(carro)) continue;
      vistos.add(carro);
      const versiones = [
        ...new Set(
          filas
            .filter((o) => o.marca === v.marca && o.modelo === v.modelo)
            .filter((o) => o.desde <= anio && anio <= o.hasta)
            .flatMap((o) => (o.version ? [o.version] : [])),
        ),
      ];
      // Con una sola no hay nada que elegir: la prueba es entre varias.
      if (versiones.length < 2) continue;
      for (const version of versiones) {
        const r = await correr("compatibilidad_vehiculo", { texto: `${carro} ${version}` });
        if (r.json.vehiculo !== `${carro} ${version}`) fallos.push(`${carro} ${version}`);
      }
    }
  }
  assert.deepEqual(fallos, []);
});

test("compatibilidad_vehiculo: la versión dicha con otras palabras", async () => {
  for (const [texto, version, vehiculo] of [
    ["Ford Explorer 2000 de 4 puertas", null, "Ford Explorer 2000 4 puertas"],
    ["F-150 2016", "pantalla de 8 pulgadas", 'Ford F-150 2016 Con pantalla de 8"'],
    ["Nissan Versa 2023", "la de 7 pulgadas", 'Nissan Versa 2023 Con pantalla de 7"'],
  ]) {
    const r = await correr("compatibilidad_vehiculo", { texto, version });
    assert.equal(r.json.vehiculo, vehiculo, texto ?? "");
  }
});

test("compatibilidad_vehiculo: un modelo que hacen varias marcas pide la marca", async () => {
  for (const [texto, modelo] of [
    ["Sprinter 2008", "Sprinter"],
    ["tengo un pickup 2008", "Pickup"],
  ]) {
    const r = await correr("compatibilidad_vehiculo", { texto });
    assert.equal(r.json.noEstaEnLaGuia, undefined, texto);
    assert.equal(r.json.falta, "marca", texto);
    assert.equal(r.json.vehiculo, modelo, texto);
    assert.ok((r.json.opciones as string[]).length > 1, texto);
  }
  // Con una marca que no lo hace, sí es un carro que la guía no trae.
  const r = await correr("compatibilidad_vehiculo", { texto: "Chevrolet Sprinter 2008" });
  assert.equal(r.json.noEstaEnLaGuia, true);
});

test("compatibilidad_vehiculo: la DMH-A5650BT lleva su nota de 1-DIN con pantalla de 2-DIN", async () => {
  // Toyota Corolla 1995: acepta un receptor de 1 DIN.
  const r = await correr("compatibilidad_vehiculo", { texto: "Toyota Corolla 1995" });
  const receptores = [
    ...(r.json.receptores as { sku: string; nota?: string }[]),
    ...(r.json.tambienCaben as { sku: string; nota?: string }[]),
  ];
  const radio = receptores.find((x) => x.sku === "DMH-A5650BT");
  assert.ok(radio, "la DMH-A5650BT no salió en Corolla 1995");
  assert.match(radio.nota ?? "", /1-DIN.*2-DIN/);
  assert.equal(receptores.filter((x) => x.nota).length, 1);
});

const compat = async (texto: string, version: string | null = null) => {
  const r = await correr("compatibilidad_vehiculo", { texto, version });
  return r.json as { vehiculo?: string; falta?: string; noReconocido?: string };
};

test("compatibilidad_vehiculo: un número o una palabra de lo que quiere comprar no elige versión", async () => {
  for (const texto of [
    "4 bocinas para Ford Explorer 2001",
    "Ford Explorer 2001, quiero 2 bocinas",
    "Nissan Versa 2024 quiero una pantalla de 7 pulgadas",
    "Ford F-150 2016 radio de 8 pulgadas",
  ]) {
    assert.equal((await compat(texto)).falta, "versión", texto);
  }
});

test("compatibilidad_vehiculo: la versión contestada aparte vale aunque sea solo un número", async () => {
  assert.equal(
    (await compat("Ford Explorer 2001", "la de 2")).vehiculo,
    "Ford Explorer 2001 2 puertas",
  );
  assert.equal(
    (await compat("Ford Explorer 2001 4 puertas")).vehiculo,
    "Ford Explorer 2001 4 puertas",
  );
});

test("compatibilidad_vehiculo: una sola versión con nombre no se elige por una palabra suelta ni al revés", async () => {
  // «Sin navegación de fábrica»: quien dice que SÍ la trae no es esa versión.
  assert.equal((await compat("Toyota Camry 2002 con navegacion")).falta, "versión");
  assert.equal((await compat("Toyota Camry 2002", "con navegación")).falta, "versión");
  assert.equal(
    (await compat("Toyota Camry 2002", "sin navegación")).vehiculo,
    "Toyota Camry 2002 Sin navegación de fábrica",
  );
  // «Con radio estándar»: «radio» es lo que pregunta, no su versión.
  assert.equal((await compat("que radio le queda a mi Toyota Yaris 2008")).falta, "versión");
  assert.equal(
    (await compat("Toyota Yaris 2008", "la estándar")).vehiculo,
    "Toyota Yaris 2008 Con radio estándar",
  );
});

test("compatibilidad_vehiculo: la versión que el cliente niega no se elige", async () => {
  // Contestó cuál NO es: con dos versiones queda la otra, o se vuelve a preguntar.
  for (const [texto, version, negada] of [
    ["Kia Sorento 2003", "no es EX", "Kia Sorento 2003 EX"],
    ["Ford F-150 2016", "la de 4, no la de 8", 'Ford F-150 2016 Con pantalla de 8"'],
    ["Honda CR-V 2017", "no es la LX", "Honda CR-V 2017 LX"],
    ["Ford F-150 2013", "no es la base", "Ford F-150 2013 Versión base, tablero clásico"],
  ]) {
    assert.notEqual((await compat(texto, version)).vehiculo, negada, `${texto} | ${version}`);
  }
  assert.equal(
    (await compat("Ford F-150 2016", "la de 4.3, no la de 8")).vehiculo,
    'Ford F-150 2016 Con pantalla de 4.3"',
  );
  // «no, es la LX» no niega: la coma separa.
  assert.equal((await compat("Honda CR-V 2017", "no, es la LX")).vehiculo, "Honda CR-V 2017 LX");
});

test("compatibilidad_vehiculo: con una sola versión con nombre, la respuesta la nombra entera", async () => {
  for (const [texto, version] of [
    ["Ford Explorer 1995", "es la de 2 puertas"],
    ["Honda Pilot 2003", "el radio esta abajo"],
    ["Audi A3 2006", "es un radio normal"],
    ["Honda Civic 2016", "ni LX ni Sport, es EX"],
  ]) {
    assert.equal((await compat(texto, version)).falta, "versión", `${texto} | ${version}`);
  }
  assert.equal(
    (await compat("Ford Explorer 1995", "la de 4 puertas")).vehiculo,
    "Ford Explorer 1995 4 puertas",
  );
  // «LX o Sport» son dos: basta que diga la suya.
  assert.equal((await compat("Honda Civic 2016", "es LX")).vehiculo, "Honda Civic 2016 LX o Sport");
});

test("compatibilidad_vehiculo: lo que quiere comprar no elige versión aunque cubra su nombre", async () => {
  for (const texto of [
    "quiero una pantalla touch para mi Ford Super Duty 2013",
    "quiero cambiar el radio de mi Ford Ranger 2019 con una pantalla de 8 pulgadas",
    "Ford F-150 2016, quiero una pantalla de 8 con bluetooth",
    "un radio sin pantalla para mi Ford Super Duty 2017",
    "que bocinas le quedan a mi Nissan Pathfinder 2003",
  ]) {
    assert.equal((await compat(texto)).falta, "versión", texto);
  }
});

test("compatibilidad_vehiculo: «le» y «se» después del carro no son las versiones LE y SE", async () => {
  for (const [texto, version] of [
    ["mi Nissan Pathfinder 2003 se le puede poner pantalla?", null],
    ["a mi Nissan Pathfinder 2003 le quedan bocinas 6.5?", null],
    ["Nissan Pathfinder 2003 se escucha mal", null],
    ["Nissan Pathfinder 2003", "que se yo"],
    ["Nissan Pathfinder 2003", "se ve como la normal"],
  ] as const) {
    assert.equal((await compat(texto, version)).falta, "versión", `${texto} | ${version}`);
  }
  for (const [texto, version] of [
    ["Nissan Pathfinder 2003 SE", null],
    ["Nissan Pathfinder 2003 la SE", null],
    ["Nissan Pathfinder 2003", "es la SE"],
    ["Nissan Pathfinder 2003", "SE"],
  ] as const) {
    assert.equal(
      (await compat(texto, version)).vehiculo,
      "Nissan Pathfinder 2003 SE",
      `${texto} | ${version}`,
    );
  }
});

test("compatibilidad_vehiculo: con una sola versión, una respuesta natural la nombra", async () => {
  for (const [carro, version, esperada] of [
    ["Dodge Ram 2013", "no tiene pantalla", "Sin pantalla"],
    ["Dodge Durango 2014", "sin pantalla", 'Sin pantalla de 8.4"'],
    ["Dodge Durango 2014", "no tiene la pantalla de 8.4", 'Sin pantalla de 8.4"'],
    ["Jeep Cherokee 2018", "es la latitude", "Latitude 2WD"],
    ["Nissan Armada 2004", "si, tiene dos zonas", "Con clima de dos zonas"],
    ["Ford Taurus 1996", "si, controles giratorios", "Con controles de clima giratorios"],
    ["Ford Explorer 1995", "la de cuatro puertas", "4 puertas"],
  ]) {
    assert.equal(
      (await compat(carro, version)).vehiculo,
      `${carro} ${esperada}`,
      `${carro} | ${version}`,
    );
  }
});

test("compatibilidad_vehiculo: «version», un color o «doble din» no eligen versión", async () => {
  for (const [texto, version] of [
    ["Ford F-150 2009", "tiene version full, no la base"],
    ["Ford F-150 2009", "es la version XL"],
    ["Ford F-150 2009", "otra version"],
    ["Chevrolet Sonic 2014 negro", null],
    ["Suzuki Equator 2010 doble din", null],
  ] as const) {
    assert.equal((await compat(texto, version)).falta, "versión", `${texto} | ${version}`);
  }
});

test("compatibilidad_vehiculo: dudar de la pantalla no es decir que no la tiene", async () => {
  for (const carro of ["Dodge Ram 2013", "Dodge Durango 2014"]) {
    for (const version of [
      "no recuerdo la pantalla",
      "no me acuerdo si tiene pantalla",
      "no se si tiene pantalla",
      "ni idea de la pantalla",
      "no estoy seguro de la pantalla",
    ]) {
      assert.equal((await compat(carro, version)).falta, "versión", `${carro} | ${version}`);
    }
  }
  for (const version of ["no trae pantalla", "no viene con pantalla", "no, no tiene pantalla"]) {
    assert.equal(
      (await compat("Dodge Ram 2013", version)).vehiculo,
      "Dodge Ram 2013 Sin pantalla",
      version,
    );
  }
});

test("compatibilidad_vehiculo: «no venía con pantalla», en pasado, también es no tenerla", async () => {
  for (const version of [
    ...["no venia con pantalla", "no traia pantalla", "no tenia pantalla", "no vino con pantalla"],
    ...["no trajo pantalla", "no le trae pantalla", "no me trae pantalla"],
    ...["no le pusieron pantalla", "no tiene de fabrica pantalla"],
  ]) {
    assert.equal(
      (await compat("Dodge Ram 2015", version)).vehiculo,
      "Dodge Ram 2015 Sin pantalla",
      version,
    );
  }
});

test("compatibilidad_vehiculo: una errata del modelo no es un modelo que falte", async () => {
  for (const texto of ["toyota corola 2010", "toyota corrolla 2010", "honda sivic 2012"]) {
    const r = await compat(texto);
    assert.doesNotMatch(JSON.stringify(r), /noReconocido/, texto);
  }
  assert.match(JSON.stringify(await compat("toyota hilux 2010")), /noReconocido/);
});

test("compatibilidad_vehiculo: un 320i es un Serie 3 y un C200, un Clase C", async () => {
  for (const [texto, modelo] of [
    ["BMW 320i 2010", /^BMW Serie 3 2010/],
    ["bmw 528 2008", /^BMW Serie 5 2008/],
    ["mercedes c200 2010", /^Mercedes-Benz Clase C 2010/],
    ["Mercedes-Benz C-200 2010", /^Mercedes-Benz Clase C 2010/],
    ["mercedes benz ml350 2008", /^Mercedes-Benz Clase ML 2008/],
  ] as const) {
    const r = await compat(texto);
    assert.match(String(r.vehiculo), modelo, texto);
    assert.equal(r.noReconocido, undefined, texto);
  }
  // Una potencia no es un modelo, y un GL450 no está en la guía.
  assert.equal((await compat("bmw 2010 amplificador de 520 w")).falta, "modelo");
  assert.match(JSON.stringify(await compat("mercedes gl450 2010")), /noReconocido/);
});

test("compatibilidad_vehiculo: el Corolla Cross no es un Corolla", async () => {
  for (const [texto, nombre] of [
    ["Toyota Corolla Cross 2012", "corolla cross"],
    ["corolla cross 2012", "corolla cross"],
    ["land cruiser prado 2005", "land cruiser prado"],
    ["toyota landcruiser prado 2005", "land cruiser prado"],
  ]) {
    const r = await compat(texto);
    assert.equal(r.vehiculo, "Toyota", texto);
    assert.equal(r.noReconocido, nombre, texto);
  }
  assert.match(String((await compat("toyota corolla 2012")).vehiculo), /^Toyota Corolla 2012/);
});

test("compatibilidad_vehiculo: una versión que la guía no trae se dice, para no volver a pedirla", async () => {
  for (const version of ["EX", "ninguna de esas"]) {
    const r = await correr("compatibilidad_vehiculo", { texto: "Honda Civic 2016", version });
    assert.equal(r.json.falta, "versión");
    assert.equal(r.json.versionNoReconocida, version);
    assert.match(String(r.json.aviso), /no vuelva a preguntarla/);
  }
});

test("buscar_productos: lo más económico es de la categoría que pidió", async () => {
  for (const [consulta, categoria] of [
    ["bocinas de 6.5 pulgadas", "Bocinas"],
    ["subwoofers", "Subwoofers"],
  ]) {
    const r = await busqueda({ consulta });
    const baratos = r.json.masEconomicos as ProductoSalida[];
    assert.equal(baratos.length, 3);
    for (const p of baratos) {
      assert.ok(perteneceACategoria(porSku.get(p.sku)!, categoria), `${consulta}: ${p.nombre}`);
    }
  }
});
