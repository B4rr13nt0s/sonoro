// Escribe una imagen en los anchos que sirve el sitio (ANCHOS_FOTO,
// lib/catalog/fotos.ts). Lo usan los tres comandos que dejan imágenes en
// public/: fotos:preparar, fotos:sin-fondo y fotos:logos.
import { mkdirSync, renameSync } from "node:fs";
import path from "node:path";

import sharp from "sharp";

import { ANCHOS_FOTO } from "../../lib/catalog/fotos.ts";

// La mayor solo la piden pantallas de alta densidad, donde la compresión no se
// distingue (comparadas a 100 % en la rejilla de la PRXG12, la peor foto). Con
// 75 en las tres, las 848 fotos pesaban 57 MB en vez de 46, y viajan en cada
// publicación.
const CALIDAD: Record<(typeof ANCHOS_FOTO)[number], number> = { 384: 75, 828: 65, 1200: 55 };

/**
 * `destinoDe(ancho)` da la ruta de cada copia. `ampliar` solo para los logos:
 * se dibujan con su ancho propio (`w-auto`), así que una copia más angosta de
 * lo que dice su nombre saldría más chica en pantallas de alta densidad.
 * Devuelve los bytes escritos.
 */
export async function escribirVariantes(
  origen: string | Buffer,
  destinoDe: (ancho: number) => string,
  { ampliar = false }: { ampliar?: boolean } = {},
): Promise<number> {
  const pesos = await Promise.all(
    ANCHOS_FOTO.map(async (ancho) => {
      const destino = destinoDe(ancho);
      mkdirSync(path.dirname(destino), { recursive: true });
      // Con nombre temporal: un corte a la mitad no deja una copia truncada
      // que la corrida siguiente daría por buena.
      const temporal = `${destino}.tmp`;
      const { size } = await sharp(origen)
        .rotate()
        .resize({ width: ancho, withoutEnlargement: !ampliar })
        .webp({ quality: CALIDAD[ancho], alphaQuality: 90, effort: 6 })
        .toFile(temporal);
      renameSync(temporal, destino);
      return size;
    }),
  );
  return pesos.reduce((suma, peso) => suma + peso, 0);
}
