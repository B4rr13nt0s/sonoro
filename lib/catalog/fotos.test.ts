import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { leerHashesDeFotos } from "../../scripts/catalogo/fotos.ts";
import {
  alertasDeFotos,
  ANCHOS_FOTO,
  CARPETA_FOTOS,
  compararConCopias,
  nombreVariante,
  urlAlAncho,
  urlDeFoto,
} from "./fotos.ts";
import { LOGOS } from "./marcas.ts";
import { esNombreDeFoto } from "./photos.ts";
import type { Producto } from "./types.ts";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PUBLIC = path.join(RAIZ, "public");
const ORIGINALES = path.join(RAIZ, "assets", "productos");

test("nombreVariante: hash y ancho en el nombre, siempre webp, con puntos en el sku", () => {
  assert.equal(nombreVariante("MJP800.4_frontal.jpg", "abc", 384), "MJP800.4_frontal.abc-384.webp");
});

test("urlDeFoto: la copia mayor, con el espacio del sku codificado", () => {
  assert.equal(
    urlDeFoto("ACX 165_frontal.webp", "abc"),
    "/fotos/productos/ACX%20165_frontal.abc-1200.webp",
  );
});

test("urlAlAncho: la copia más chica que alcanza, y la mayor si ninguna alcanza", () => {
  const src = urlDeFoto("A_frontal.webp", "abc");
  const de = (ancho: number) => `/fotos/productos/A_frontal.abc-${ancho}.webp`;
  assert.equal(urlAlAncho(src, 100), de(384));
  assert.equal(urlAlAncho(src, 384), de(384));
  assert.equal(urlAlAncho(src, 385), de(828));
  assert.equal(urlAlAncho(src, 1200), de(1200));
  assert.equal(urlAlAncho(src, 3840), de(1200));
});

test("urlAlAncho: una imagen sin copias se devuelve igual", () => {
  assert.equal(urlAlAncho("/logos/x.png", 384), "/logos/x.png");
});

test("compararConCopias: nueva, reemplazada, incompleta y sobrante", () => {
  const copias = (archivo: string, hash: string) =>
    ANCHOS_FOTO.map((ancho) => nombreVariante(archivo, hash, ancho));
  const enDisco = new Map([
    ["D_frontal.webp", "h4"], // incompleta
    ["C_frontal.webp", "nuevo"], // reemplazada
    ["B_frontal.webp", "h2"], // nueva
    ["A_frontal.webp", "h1"], // al día
  ]);
  const existentes = new Set([
    ...copias("A_frontal.webp", "h1"),
    ...copias("C_frontal.webp", "viejo"),
    ...copias("D_frontal.webp", "h4").slice(1),
  ]);
  const d = compararConCopias(enDisco, existentes);
  assert.deepEqual(d.sinPreparar, ["B_frontal.webp", "C_frontal.webp", "D_frontal.webp"]);
  assert.deepEqual(d.sobrantes, copias("C_frontal.webp", "viejo").sort());
  assert.equal(alertasDeFotos(d).length, 6);
});

// Una alerta del importador se lee poco: si las copias no están al día, el
// sitio mostraría una foto vieja o ninguna. Arreglo: `npm run fotos:preparar`
// y commitear public/fotos/.
test(
  "las copias de public/ coinciden con assets/productos",
  { skip: !existsSync(ORIGINALES) && "no hay assets/productos/ en este checkout" },
  () => {
    const copias = new Set(readdirSync(path.join(PUBLIC, CARPETA_FOTOS)));
    // La misma regla de nombres que `fotos:preparar`: un archivo mal nombrado
    // («SRX62 frontal.webp») no se prepara, y el importador ya lo reporta.
    const originales = new Map(
      [...leerHashesDeFotos(ORIGINALES)].filter(([nombre]) => esNombreDeFoto(nombre)),
    );
    assert.deepEqual(alertasDeFotos(compararConCopias(originales, copias)), []);
  },
);

test("toda foto del catálogo, de la portada y de las marcas existe en sus tres anchos", () => {
  const catalogo = JSON.parse(
    readFileSync(path.join(RAIZ, "data", "catalog.json"), "utf-8"),
  ) as Producto[];
  const portada = [
    ...readFileSync(path.join(RAIZ, "app", "page.tsx"), "utf-8").matchAll(
      /"([^"]+_pagina_de_inicio)\.webp"/g,
    ),
  ].map((m) => `/fotos_pagina_de_inicio/${m[1]}-1200.webp`);
  assert.ok(portada.length > 0);
  const urls = [
    ...catalogo.flatMap((p) => p.imagenes.map((i) => i.url)),
    ...portada,
    ...Object.values(LOGOS).map((logo) => logo.src),
  ];
  const faltan = urls.flatMap((url) =>
    ANCHOS_FOTO.map((ancho) => decodeURIComponent(urlAlAncho(url, ancho))).filter(
      (ruta) => !/-\d+\.webp$/.test(ruta) || !existsSync(path.join(PUBLIC, ruta)),
    ),
  );
  assert.deepEqual(faltan, []);
});
