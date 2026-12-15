// Prueba en Node las reglas que corren en Apps Script, dentro del libro
// SONORO_CATALOGO (docs/apps-script/revision-catalogo.gs). El archivo es
// JavaScript plano sin módulos: se evalúa en un contexto de vm y las funciones
// y `var` quedan como propiedades del contexto.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

import { formatQ } from "../../lib/format/precio.ts";

type Fila = {
  hoja: string;
  sku: string;
  nombre: string;
  precio: unknown;
  precioAntes: unknown;
  disponibilidad: string;
  activo: boolean;
};
type Publicado = {
  sku: string;
  nombre: string;
  precioCents: number;
  disponibilidad: string;
  activo: boolean;
};
type Hallazgo = { sku: string; nombre: string; motivo: string };
type Revision = {
  formatoQ(cents: number): string;
  filasDeHoja(hoja: string, valores: unknown[][]): { filas: Fila[]; faltantes: string[] };
  revisarCatalogo(filas: Fila[], publicados: Publicado[]): Hallazgo[];
};

const RUTA = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "docs",
  "apps-script",
  "revision-catalogo.gs",
);
const contexto = vm.createContext({});
vm.runInContext(readFileSync(RUTA, "utf-8"), contexto);
const r = contexto as unknown as Revision;
// Los objetos salen de otro realm: se pasan por JSON para compararlos con deepEqual.
const plano = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

const fila = (sku: string, precio: unknown, extra: Partial<Fila> = {}): Fila => ({
  hoja: "SUBWOOFERS",
  sku,
  nombre: `N ${sku}`,
  precio,
  precioAntes: "",
  disponibilidad: "disponible",
  activo: true,
  ...extra,
});
const pub = (sku: string, precioCents: number, extra: Partial<Publicado> = {}): Publicado => ({
  sku,
  nombre: `N ${sku}`,
  precioCents,
  disponibilidad: "disponible",
  activo: true,
  ...extra,
});
const motivos = (filas: Fila[], publicados: Publicado[]) =>
  plano(r.revisarCatalogo(filas, publicados)).map((h) => h.motivo);

test("formatoQ da lo mismo que formatQ", () => {
  for (const cents of [0, 8950, 245000, 1230000, 100000000]) {
    assert.equal(r.formatoQ(cents), formatQ(cents));
  }
});

test("filasDeHoja encuentra encabezados con espacios y mayúsculas", () => {
  const { filas, faltantes } = plano(
    r.filasDeHoja("SUBWOOFERS", [
      [" SKU ", "Nombre", "Precio ", "precio_antes", "DISPONIBILIDAD", "activo"],
      ["SQ12-D2", "Serie SQ", 2450, "", "disponible", true],
    ]),
  );
  assert.deepEqual(faltantes, []);
  assert.deepEqual(filas, [
    {
      hoja: "SUBWOOFERS",
      sku: "SQ12-D2",
      nombre: "Serie SQ",
      precio: 2450,
      precioAntes: "",
      disponibilidad: "disponible",
      activo: true,
    },
  ]);
});

test("filasDeHoja lista las columnas que faltan", () => {
  const { faltantes } = plano(
    r.filasDeHoja("X", [["sku", "nombre", "precio", "disponibilidad", "activo"]]),
  );
  assert.deepEqual(faltantes, ["precio_antes"]);
});

test("filasDeHoja ignora filas sin sku", () => {
  const { filas } = plano(
    r.filasDeHoja("X", [
      ["sku", "nombre", "precio", "precio_antes", "disponibilidad", "activo"],
      ["  ", "", "", "", "", ""],
      ["", "", "", "", "", ""],
    ]),
  );
  assert.deepEqual(filas, []);
});

test("filasDeHoja lee activo escrito como texto", () => {
  const { filas } = plano(
    r.filasDeHoja("X", [
      ["sku", "nombre", "precio", "precio_antes", "disponibilidad", "activo"],
      ["A", "a", 1, "", "disponible", "FALSO"],
      ["B", "b", 1, "", "disponible", "VERDADERO"],
    ]),
  );
  assert.deepEqual(
    filas.map((f) => f.activo),
    [false, true],
  );
});

test("regla 1: un precio que baja 99 % se avisa", () => {
  assert.deepEqual(motivos([fila("A", 24.5)], [pub("A", 245000)]), [
    "Q 2,450.00 → Q 24.50 (−99 %)",
  ]);
});

test("regla 1: subir exactamente 50 % no se avisa", () => {
  assert.deepEqual(motivos([fila("A", 1500)], [pub("A", 100000)]), []);
});

test("regla 1: subir más de 50 % se avisa", () => {
  assert.deepEqual(motivos([fila("A", 1501)], [pub("A", 100000)]), [
    "Q 1,000.00 → Q 1,501.00 (+50 %)",
  ]);
});

test("regla 2: un precio menor que Q 10.00 se avisa", () => {
  assert.deepEqual(motivos([fila("A", 5)], [pub("A", 500)]), ["precio menor que Q 10.00 (Q 5.00)"]);
});

test("un precio escrito como texto se avisa sin caerse", () => {
  assert.deepEqual(motivos([fila("A", "2,450.00")], [pub("A", 245000)]), [
    "el precio no es un número",
  ]);
});

test("regla 3: precio anterior que no es mayor se avisa; vacío no", () => {
  assert.deepEqual(motivos([fila("A", 1000, { precioAntes: 900 })], [pub("A", 100000)]), [
    "precio anterior (Q 900.00) no es mayor que el precio (Q 1,000.00)",
  ]);
  assert.deepEqual(motivos([fila("A", 1000)], [pub("A", 100000)]), []);
});

const bajas = (n: number) => {
  const skus = Array.from({ length: n }, (_, i) => `S${i}`);
  return motivos(
    skus.map((s) => fila(s, 1000, { disponibilidad: "agotado" })),
    skus.map((s) => pub(s, 100000)),
  );
};

test("regla 4: once productos que pasan a agotado se avisan", () => {
  assert.deepEqual(bajas(11), Array(11).fill("pasa a agotado o inactivo (11 en total)"));
});

test("regla 4: diez no se avisan", () => {
  assert.deepEqual(bajas(10), []);
});

test("una fila inactiva no pasa por la regla de precio mínimo", () => {
  assert.deepEqual(
    motivos([fila("A", 1, { activo: false })], [pub("A", 100, { activo: false })]),
    [],
  );
});

test("un sku nuevo solo pasa por las reglas 2 y 3", () => {
  assert.deepEqual(motivos([fila("NUEVO", 1)], []), ["precio menor que Q 10.00 (Q 1.00)"]);
});
