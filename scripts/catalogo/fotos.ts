// Los hashes de las fotos originales de assets/productos/. Los usan el
// importador (scripts/import-catalog.ts) y `npm run fotos:preparar`; la lógica
// pura vive en lib/catalog/fotos.ts.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

/** Los 12 primeros caracteres hex del sha-256: suficiente para distinguir versiones de una foto. */
export function hashDeFoto(contenido: Buffer): string {
  return createHash("sha256").update(contenido).digest("hex").slice(0, 12);
}

/**
 * Archivo → hash de cada foto de la carpeta. Ignora archivos punto
 * (.gitkeep, .DS_Store) y subcarpetas; una carpeta que no existe es una
 * carpeta vacía (repo fresco, antes de la primera foto).
 */
export function leerHashesDeFotos(carpeta: string): Map<string, string> {
  const hashes = new Map<string, string>();
  if (!existsSync(carpeta)) return hashes;
  for (const entrada of readdirSync(carpeta, { withFileTypes: true })) {
    if (!entrada.isFile() || entrada.name.startsWith(".")) continue;
    hashes.set(entrada.name, hashDeFoto(readFileSync(path.join(carpeta, entrada.name))));
  }
  return hashes;
}
