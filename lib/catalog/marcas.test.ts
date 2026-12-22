import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import { LOGOS, ORDEN_MARCAS, ordenarMarcas } from "./marcas.ts";

const b = (slug: string, nombre = slug) => ({ slug, nombre });

test("ordenarMarcas: el orden del negocio, y las desconocidas al final por nombre", () => {
  const alfabetico = [
    "cerwin-vega",
    "focal",
    "jbl",
    "kbt",
    "memphis",
    "pioneer",
    "rockford-fosgate",
    "soundskins",
  ];
  assert.deepEqual(
    ordenarMarcas(alfabetico.map((s) => b(s))).map((m) => m.slug),
    [...ORDEN_MARCAS],
  );
  assert.deepEqual(
    ordenarMarcas([b("zeta", "Zeta"), b("memphis"), b("alfa", "Alfa")]).map((m) => m.slug),
    ["memphis", "alfa", "zeta"],
  );
});

test("cada logo declarado tiene su archivo", () => {
  for (const { src } of Object.values(LOGOS)) {
    assert.ok(existsSync(`public${src}`), `falta el archivo ${src}`);
  }
});

// El botón de publicar no se frena por un logo que falta —el sitio muestra el
// nombre (LogoMarca)— y corre las pruebas con PUBLICANDO=1. El CI sí falla, y
// ahí se agrega.
test(
  "hay logo para cada marca del catálogo",
  { skip: process.env.PUBLICANDO === "1" && "al publicar no frena" },
  () => {
    const marcas: { slug: string }[] = JSON.parse(readFileSync("data/brands.json", "utf-8"));
    for (const { slug } of marcas) assert.ok(LOGOS[slug], `falta el logo de ${slug}`);
  },
);
