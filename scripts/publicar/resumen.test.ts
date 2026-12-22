import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { alResumen } from "./resumen.ts";

test("alResumen escribe el motivo en el resumen de la ejecución, si lo hay", () => {
  const carpeta = mkdtempSync(path.join(tmpdir(), "resumen-"));
  const archivo = path.join(carpeta, "resumen.md");
  const antes = process.env.GITHUB_STEP_SUMMARY;
  try {
    process.env.GITHUB_STEP_SUMMARY = archivo;
    alResumen("Importación abortada", ["BOCINAS fila 4: el precio llegó como texto"]);
    assert.equal(
      readFileSync(archivo, "utf-8"),
      "## Importación abortada\n\n- BOCINAS fila 4: el precio llegó como texto\n\n",
    );
    // Fuera de GitHub no hay resumen: no hace nada y no falla.
    delete process.env.GITHUB_STEP_SUMMARY;
    alResumen("Otra", ["x"]);
    assert.doesNotMatch(readFileSync(archivo, "utf-8"), /Otra/);
  } finally {
    if (antes === undefined) delete process.env.GITHUB_STEP_SUMMARY;
    else process.env.GITHUB_STEP_SUMMARY = antes;
    rmSync(carpeta, { recursive: true, force: true });
  }
});
