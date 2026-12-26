import test from "node:test";
import assert from "node:assert/strict";

import type { Celda, FilaCruda } from "./contrato.ts";
import { normalizarFila } from "./filas.ts";
import { defHoja, type NombreHoja } from "./hojas.ts";

const SUBWOOFER: Record<string, Celda> = {
  sku: "TS-W312D4",
  slug: "pioneer-ts-w312d4",
  nombre: 'Subwoofer Champion Series 12" TS-W312D4',
  marca: "Pioneer",
  descripcion_corta: "Subwoofer de 12 pulgadas de doble bobina",
  precio: 800,
  precio_antes: null,
  disponibilidad: "disponible",
  garantia_meses: null,
  destacado: "VERDADERO",
  activo: "FALSO",
  categoria: "carro",
  medida: '12"',
  potencia_rms_w: 500,
  impedancia_ohm: "4", // las columnas con lista llegan como texto
  bobinas: "doble",
  profundidad_mm: 157,
  sensibilidad_db: null,
  spec_1_etiqueta: "Potencia máxima",
  spec_1_valor: "1,600 W",
};

function normalizar(hoja: NombreHoja, celdas: Record<string, Celda>) {
  const fila: FilaCruda = { hoja, numero: 2, celdas };
  return normalizarFila(fila, defHoja(hoja));
}

function motivo(hoja: NombreHoja, celdas: Record<string, Celda>): string {
  const r = normalizar(hoja, celdas);
  assert.equal(r.ok, false, "se esperaba un rechazo");
  return r.ok ? "" : r.motivo;
}

test("fila válida: tipos convertidos, atributos sin vacíos, libres en orden", () => {
  const r = normalizar("SUBWOOFERS", SUBWOOFER);
  assert.ok(r.ok);
  assert.deepEqual(r.fila, {
    sku: "TS-W312D4",
    slug: "pioneer-ts-w312d4",
    nombre: 'Subwoofer Champion Series 12" TS-W312D4',
    marca: "Pioneer",
    descripcionCorta: "Subwoofer de 12 pulgadas de doble bobina",
    precioCents: 80000,
    disponibilidad: "disponible",
    destacado: true,
    activo: false,
    uso: ["carro"],
    omitidas: [],
    atributos: {
      medida: '12"',
      potencia_rms_w: 500,
      impedancia_ohm: 4,
      bobinas: "doble",
      profundidad_mm: 157,
    },
    libres: [{ etiqueta: "Potencia máxima", valor: "1,600 W" }],
  });
});

test("precio: centavos sin error de punto flotante, y más de dos decimales se rechaza", () => {
  const r = normalizar("SUBWOOFERS", { ...SUBWOOFER, precio: 1350.29, precio_antes: 1500 });
  assert.ok(r.ok);
  assert.equal(r.fila.precioCents, 135029);
  assert.equal(r.fila.precioAntesCents, 150000);

  assert.match(motivo("SUBWOOFERS", { ...SUBWOOFER, precio: 12.345 }), /12\.345/);
});

test("obligatorio vacío: los reporta todos", () => {
  const m = motivo("SUBWOOFERS", { ...SUBWOOFER, sku: "  ", medida: null, bobinas: "" });
  assert.match(m, /sku: obligatorio vacío/);
  assert.match(m, /medida: obligatorio vacío/);
  assert.match(m, /bobinas: obligatorio vacío/);
});

test("valor fuera de lista", () => {
  assert.match(motivo("SUBWOOFERS", { ...SUBWOOFER, medida: '7"' }), /^medida:/);
  assert.match(motivo("SUBWOOFERS", { ...SUBWOOFER, impedancia_ohm: "5" }), /^impedancia_ohm:/);
  assert.match(motivo("SUBWOOFERS", { ...SUBWOOFER, bobinas: "cuádruple" }), /^bobinas:/);
  assert.match(
    motivo("SUBWOOFERS", { ...SUBWOOFER, disponibilidad: "pronto" }),
    /^disponibilidad:/,
  );
});

test("número escrito con letras: se rechaza, no se convierte en silencio", () => {
  assert.match(motivo("SUBWOOFERS", { ...SUBWOOFER, potencia_rms_w: "500 W" }), /^potencia_rms_w:/);
});

test("booleano ilegible", () => {
  assert.match(motivo("SUBWOOFERS", { ...SUBWOOFER, destacado: "SI" }), /^destacado:/);
});

test("booleano: acepta celda booleana y VERDADERO/FALSO en cualquier caja", () => {
  const r = normalizar("RECEPTORES", {
    ...SUBWOOFER,
    formato: "2-din",
    pantalla_pulg: 6.8,
    carplay: true,
    android_auto: "falso",
    salidas_preamp_pares: 3,
    salidas_preamp_voltaje: 4,
  });
  assert.ok(r.ok);
  assert.equal(r.fila.atributos.carplay, true);
  assert.equal(r.fila.atributos.android_auto, false);
});

test("spec libre con etiqueta y sin valor: se omite y se avisa; valor sin etiqueta rechaza", () => {
  const r = normalizar("SUBWOOFERS", { ...SUBWOOFER, spec_2_etiqueta: "Caja" });
  assert.ok(r.ok);
  assert.equal(r.fila.libres.length, 1);
  assert.match(r.fila.omitidas[0], /spec_2 «Caja» no tiene valor/);
  const m = motivo("SUBWOOFERS", { ...SUBWOOFER, spec_2_valor: "Sellada" });
  assert.match(m, /^spec_2 tiene solo etiqueta o solo valor/);
});

test("ESPECIALES: categorias se separa por comas, y vacía se rechaza", () => {
  const especial = { ...SUBWOOFER, categorias: "Subwoofers, Bocinas," };
  const r = normalizar("ESPECIALES", especial);
  assert.ok(r.ok);
  assert.deepEqual(r.fila.categoriasSecundarias, ["Subwoofers", "Bocinas"]);
  assert.deepEqual(r.fila.atributos, {});

  assert.match(
    motivo("ESPECIALES", { ...especial, categorias: null }),
    /categorias: obligatorio vacío/,
  );
});

test("los textos libres colapsan espacios internos; sku y slug no se arreglan en silencio", () => {
  const r = normalizar("SUBWOOFERS", {
    ...SUBWOOFER,
    nombre: '  Subwoofer  Champion Series 12"   TS-W312D4 ',
    marca: "Rockford  Fosgate",
    descripcion_corta: "Doble  bobina",
    spec_1_etiqueta: "Potencia  máxima",
    spec_1_valor: "1,600   W",
  });
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.equal(r.fila.nombre, 'Subwoofer Champion Series 12" TS-W312D4');
  assert.equal(r.fila.marca, "Rockford Fosgate");
  assert.equal(r.fila.descripcionCorta, "Doble bobina");
  assert.deepEqual(r.fila.libres, [{ etiqueta: "Potencia máxima", valor: "1,600 W" }]);

  // Un sku con doble espacio sigue llegando tal cual: el esquema lo rechaza.
  const sku = normalizar("SUBWOOFERS", { ...SUBWOOFER, sku: "TS  W312D4" });
  assert.equal(sku.ok && sku.fila.sku, "TS  W312D4");
});

const AMPLIFICADOR: Record<string, Celda> = {
  sku: "CM-1500X1",
  slug: "memphis-cm-1500x1",
  nombre: "Amplificador monoblock CM-1500X1",
  marca: "Memphis",
  descripcion_corta: "Amplificador monoblock clase D",
  precio: 3000,
  disponibilidad: "disponible",
  destacado: "FALSO",
  activo: "VERDADERO",
  categoria: "marino, motorsports",
  canales: 1,
  clase: "D",
  potencia_rms_w: "1,500 W @ 1 Ω · 900 W @ 2 Ω · 500 W @ 4 Ω",
  dimensiones: "300 × 200 × 50 mm",
};

test("amplificador: potencia por impedancia y dimensiones se normalizan", () => {
  const r = normalizar("AMPLIFICADORES", AMPLIFICADOR);
  assert.equal(r.ok, true);
  if (!r.ok) return;
  assert.deepEqual(r.fila.atributos.potencia_rms_w, [
    { w: 1500, ohm: 1 },
    { w: 900, ohm: 2 },
    { w: 500, ohm: 4 },
  ]);
  assert.deepEqual(r.fila.atributos.dimensiones, [300, 200, 50]);
});

test("amplificador: potencia sin impedancia o dimensiones sin unidad rechazan la fila", () => {
  const m = motivo("AMPLIFICADORES", {
    ...AMPLIFICADOR,
    potencia_rms_w: 1500,
    dimensiones: "300 × 200 × 50",
  });
  assert.match(m, /potencia_rms_w: «1500» no tiene el formato/);
  assert.match(m, /dimensiones: «300 × 200 × 50» no tiene el formato/);
  // Un valor ilegible no se repite como «obligatorio vacío».
  assert.doesNotMatch(m, /obligatorio vacío/);
});

test("amplificador: dimensiones es obligatoria", () => {
  assert.match(
    motivo("AMPLIFICADORES", { ...AMPLIFICADOR, dimensiones: null }),
    /dimensiones: obligatorio vacío/,
  );
});

test("subwoofer: la potencia sigue siendo un número", () => {
  assert.match(
    motivo("SUBWOOFERS", { ...SUBWOOFER, potencia_rms_w: "500 W @ 4 Ω" }),
    /^potencia_rms_w:/,
  );
});

test("categoria (uso): lista separada por comas, y vacía o desconocida se rechaza", () => {
  const r = normalizar("SUBWOOFERS", { ...SUBWOOFER, categoria: "marino, motorsports" });
  assert.ok(r.ok);
  assert.deepEqual(r.fila.uso, ["marino", "motorsports"]);
  assert.match(
    motivo("SUBWOOFERS", { ...SUBWOOFER, categoria: null }),
    /categoria: obligatorio vacío/,
  );
  assert.match(motivo("SUBWOOFERS", { ...SUBWOOFER, categoria: "lancha" }), /no es un uso válido/);
  assert.match(motivo("SUBWOOFERS", { ...SUBWOOFER, categoria: "carro, carro" }), /repetido/);
});

test("amplificador multicanal: la potencia descriptiva se guarda tal cual", () => {
  const texto = "180 W × 4 @ 2 Ω · 120 W × 4 @ 4 Ω · 360 W × 2 @ 4 Ω puente";
  const r = normalizar("AMPLIFICADORES", { ...AMPLIFICADOR, potencia_rms_w: texto });
  assert.ok(r.ok);
  assert.equal(r.fila.atributos.potencia_rms_w, texto);
});

test("precio 0 o negativo: se rechaza, no se publica como «Q 0.00»", () => {
  // Un precio vacío ya se rechazaba; el 0 (un marcador de posición olvidado en
  // la hoja) se colaba y el sitio y el mensaje de WhatsApp decían «Q 0.00».
  assert.match(motivo("SUBWOOFERS", { ...SUBWOOFER, precio: 0 }), /precio/i);
  assert.match(motivo("SUBWOOFERS", { ...SUBWOOFER, precio: -5 }), /precio/i);
});

test("una spec que Sheets convirtió en número o fecha rechaza la fila", () => {
  // «0.05%» llega como 0.0005 y «1/4» como un número de serie.
  for (const valor of [0.0005, 46026, true]) {
    const m = motivo("SUBWOOFERS", { ...SUBWOOFER, spec_1_valor: valor });
    assert.match(m, /spec_1_valor/);
    assert.match(m, /Texto sin formato/);
  }
  assert.match(motivo("SUBWOOFERS", { ...SUBWOOFER, spec_1_etiqueta: 12 }), /spec_1_etiqueta/);
});

test("una celda con error de la hoja rechaza la fila en vez de perder el dato", () => {
  assert.match(
    motivo("SUBWOOFERS", { ...SUBWOOFER, precio_antes: "#N/A" }),
    /precio_antes: .*#N\/A/,
  );
  assert.match(
    motivo("SUBWOOFERS", { ...SUBWOOFER, profundidad_mm: "#FECHA! (46026)" }),
    /profundidad_mm: Sheets la convirtió en fecha/,
  );
});
