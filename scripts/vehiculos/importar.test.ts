import test from "node:test";
import assert from "node:assert/strict";

import type { Vehiculo } from "../../lib/vehiculos/types.ts";
import type { Celda, LibroCrudo } from "../catalogo/contrato.ts";
import { importarVehiculos } from "./importar.ts";
import { FILA_VALIDA, filaVehiculo, LISTAS_DE_PRUEBA, libroVehiculos } from "./libro-de-prueba.ts";

const ctx = { skusCatalogo: new Set(["KSM-8", "OEMBKT60", "OEMBKT69"]), anioActual: 2026 };

/** El primer vehículo que publicaría ese libro. */
function publicado(libro: LibroCrudo): Vehiculo {
  const r = importarVehiculos(libro, ctx);
  assert.ok(r.tipo === "listo" && r.archivo);
  return r.archivo.vehiculos[0];
}

function fila(valores: Record<string, Celda> = {}): Celda[] {
  return filaVehiculo({ ...FILA_VALIDA, ...valores });
}

test("el contrato roto aborta", () => {
  const r = importarVehiculos(libroVehiculos({ hojas: ["VEHICULOS"] }), ctx);
  assert.equal(r.tipo, "abortar");
});

test("sin ninguna fila publicable aborta, y lista los problemas del borrador", () => {
  const r = importarVehiculos(
    libroVehiculos({
      vehiculos: [fila({ revisado: "no" }), fila({ revisado: "no", desde: 1900, modelo: "Yaris" })],
    }),
    ctx,
  );
  assert.equal(r.tipo, "abortar");
  assert.ok(r.tipo === "abortar");
  assert.match(r.motivos[0], /ninguna fila/i);
  assert.ok(
    r.motivos.some((m) => m.includes("fila 3") && m.includes("desde")),
    r.motivos.join("\n"),
  );
});

test("también aborta si todas las revisadas están rechazadas", () => {
  const r = importarVehiculos(libroVehiculos({ vehiculos: [fila({ desde: 1900 })] }), ctx);
  assert.equal(r.tipo, "abortar");
  assert.ok(r.tipo === "abortar");
  assert.ok(r.motivos.some((m) => m.includes("fila 2") && m.includes("desde")));
});

test("con una fila rechazada no hay archivo, pero sí reporte", () => {
  const r = importarVehiculos(
    libroVehiculos({ vehiculos: [fila(), fila({ modelo: "Yaris", radio_1din: "x" })] }),
    ctx,
  );
  assert.equal(r.tipo, "listo");
  assert.ok(r.tipo === "listo");
  assert.equal(r.archivo, null);
  assert.equal(r.rechazadas, 1);
  assert.equal(r.publicadas, 1);
  assert.ok(r.reporte.includes("## Filas rechazadas"));
  assert.ok(r.reporte.includes("VEHICULOS fila 3"));
});

test("revisado = no: no se publica, y sus problemas van a «Filas sin revisar» sin frenar", () => {
  const r = importarVehiculos(
    libroVehiculos({
      vehiculos: [fila(), fila({ modelo: "Yaris", revisado: "no", radio_1din: "x" })],
    }),
    ctx,
  );
  assert.equal(r.tipo, "listo");
  assert.ok(r.tipo === "listo");
  assert.notEqual(r.archivo, null);
  assert.equal(r.archivo?.vehiculos.length, 1);
  assert.equal(r.rechazadas, 0);
  assert.equal(r.sinRevisar, 1);
  const sinRevisar = r.reporte.slice(r.reporte.indexOf("## Filas sin revisar"));
  assert.ok(sinRevisar.includes("fila 3"), r.reporte);
});

test("una fila del borrador que se cruza con una revisada no la despublica", () => {
  const r = importarVehiculos(
    libroVehiculos({ vehiculos: [fila(), fila({ revisado: "no", desde: 2012, hasta: 2015 })] }),
    ctx,
  );
  assert.ok(r.tipo === "listo");
  assert.equal(r.rechazadas, 0);
  assert.equal(r.archivo?.vehiculos.length, 1);
});

test("el orden de salida es determinista", () => {
  const filas = [
    fila({ modelo: "Yaris", desde: 2006, hasta: 2011 }),
    fila({ marca: "Honda", modelo: "Civic", desde: 2006, hasta: 2011 }),
    fila({ desde: 2009, hasta: 2013 }),
    fila({ desde: 2003, hasta: 2008 }),
  ];
  const ida = importarVehiculos(libroVehiculos({ vehiculos: filas }), ctx);
  const vuelta = importarVehiculos(libroVehiculos({ vehiculos: [...filas].reverse() }), ctx);
  assert.ok(ida.tipo === "listo" && vuelta.tipo === "listo");
  assert.equal(JSON.stringify(ida.archivo), JSON.stringify(vuelta.archivo));
  assert.deepEqual(
    ida.archivo?.vehiculos.map((v) => `${v.modeloSlug} ${v.desde}`),
    ["civic 2006", "corolla 2003", "corolla 2009", "yaris 2006"],
  );
});

test("schemaVersion es 1", () => {
  const r = importarVehiculos(libroVehiculos(), ctx);
  assert.ok(r.tipo === "listo");
  assert.equal(r.archivo?.schemaVersion, 1);
});

test("perder de golpe una parte grande de lo publicado aborta, salvo que se acepte", () => {
  const libro = libroVehiculos({ vehiculos: [fila()] });
  const cien = Array<Vehiculo>(100).fill(publicado(libro));
  const r = importarVehiculos(libro, { ...ctx, publicados: cien });
  assert.ok(r.tipo === "abortar");
  assert.match(r.motivos[0], /hoy hay 100: faltan 99/);
  assert.equal(
    importarVehiculos(libro, { ...ctx, publicados: cien, aceptarBaja: true }).tipo,
    "listo",
  );
  assert.equal(importarVehiculos(libro, { ...ctx, publicados: cien.slice(0, 1) }).tipo, "listo");
});

test("un accesorio con #N/A rechaza la fila: vacío querría decir «cabe»", () => {
  const r = importarVehiculos(
    libroVehiculos({ vehiculos: [fila(), fila({ modelo: "Yaris", accesorio_1: "#N/A" })] }),
    ctx,
  );
  assert.ok(r.tipo === "listo");
  assert.equal(r.rechazadas, 1);
  assert.equal(r.archivo, null);
  assert.match(r.reporte, /accesorio_1: la celda tiene un error de la hoja/);
});

test("vaciar una columna aborta aunque estén todos los vehículos, y dice cuál", () => {
  const modelos = Array.from({ length: 60 }, (_, i) => `Modelo ${i}`);
  // Seis de sesenta: lejos del 20 % de los accesorios.
  const conTercera = (i: number, accesorio_3: Celda): Record<string, Celda> =>
    i < 6
      ? {
          ubicacion_2: "Adelante",
          medida_2: '5.25"',
          ubicacion_3: "Bandeja trasera",
          medida_3: '6x9"',
          accesorio_3,
        }
      : {};
  const libro = (accesorio: Celda, extra: Record<string, Celda> = {}) =>
    libroVehiculos({
      listas: [...LISTAS_DE_PRUEBA, ["Adelante", null]],
      vehiculos: modelos.map((modelo, i) =>
        fila({ modelo, ...conTercera(i, accesorio), ...extra }),
      ),
    });
  const bueno = importarVehiculos(libro("otro"), ctx);
  assert.ok(bueno.tipo === "listo" && bueno.archivo);
  const conPublicados = { ...ctx, publicados: bueno.archivo.vehiculos };

  assert.equal(importarVehiculos(libro("otro"), conPublicados).tipo, "listo");
  const r = importarVehiculos(libro(null), conPublicados);
  assert.ok(r.tipo === "abortar");
  assert.equal(r.motivos.length, 1);
  assert.match(r.motivos[0], /«accesorio_3» publicaría 0 dato\(s\) y hoy hay 6/);
  assert.equal(
    importarVehiculos(libro(null), { ...conPublicados, aceptarBaja: true }).tipo,
    "listo",
  );
  const sinRadio = importarVehiculos(libro("otro", { radio_2din: null }), conPublicados);
  assert.ok(sinRadio.tipo === "abortar");
  assert.match(sinRadio.motivos[0], /«radio_2din»/);
});
