// El resumen de la ejecución de GitHub es lo único que lee quien pulsa el botón
// de publicar: lo que solo sale por consola no lo ve. Fuera de GitHub no hay
// resumen y no hace nada.

import { appendFileSync } from "node:fs";

export function alResumen(titulo: string, lineas: readonly string[]): void {
  const archivo = process.env.GITHUB_STEP_SUMMARY;
  if (!archivo) return;
  appendFileSync(archivo, `## ${titulo}\n\n${lineas.map((l) => `- ${l}`).join("\n")}\n\n`);
}
