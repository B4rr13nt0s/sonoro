import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { hashDeFoto, leerHashesDeFotos } from "./fotos.ts";

const carpetaTemporal = () => mkdtempSync(path.join(tmpdir(), "fotos-"));

test("hashDeFoto: los 12 primeros hex del sha-256 del contenido", () => {
  assert.equal(hashDeFoto(Buffer.from("abc")), "ba7816bf8f01");
});

test("leerHashesDeFotos: hash por archivo, sin archivos punto ni subcarpetas", () => {
  const dir = carpetaTemporal();
  writeFileSync(path.join(dir, "A_frontal.webp"), "abc");
  writeFileSync(path.join(dir, ".gitkeep"), "");
  mkdirSync(path.join(dir, "sub"));
  writeFileSync(path.join(dir, "sub", "B_frontal.webp"), "abc");
  assert.deepEqual([...leerHashesDeFotos(dir)], [["A_frontal.webp", "ba7816bf8f01"]]);
});

test("leerHashesDeFotos: una carpeta que no existe es una carpeta vacía", () => {
  assert.equal(leerHashesDeFotos(path.join(tmpdir(), "no-existe-fotos-xyz")).size, 0);
});
