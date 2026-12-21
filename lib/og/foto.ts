// La foto del producto dentro de la imagen OG, y la imagen OG como JPG.
//
// Dos conversiones, las dos por lo mismo —que WhatsApp muestre la tarjeta—:
// las fotos del catálogo son WebP, que el motor de ImageResponse no dibuja de
// forma fiable, así que viajan como data URI JPG; y la tarjeta ya armada sale
// de ImageResponse en PNG, que con una foto adentro pesa demasiado para la
// vista grande de un enlace.
import { readFile } from "node:fs/promises";
import path from "node:path";

import sharp from "sharp";

// El lado del hueco de la foto en la tarjeta (opengraph-image.tsx).
export const LADO_FOTO_OG = 550;
const CALIDAD = 85;
const BLANCO = "#ffffff";

/**
 * El archivo de public/ que sirve `url`. Del disco y no de la red: cada build
 * bajaba 334 fotos de Blob, y así se agotó su cuota mensual (diciembre de 2026).
 * Solo corre al compilar —la ruta es estática—, así que public/ siempre está;
 * `turbopackIgnore` evita que el empaquetador meta la carpeta en la función.
 */
function leerDePublic(url: string): Promise<Buffer> {
  return readFile(
    path.join(/*turbopackIgnore: true*/ process.cwd(), "public", decodeURIComponent(url)),
  );
}

/**
 * La foto de `url` lista para un <img> de ImageResponse, o `null` si no se pudo
 * leer: una foto que falta no tumba el build, la ficha sale con la tarjeta sin foto.
 */
export async function fotoParaOg(
  url: string,
  leer: (url: string) => Promise<Buffer> = leerDePublic,
): Promise<string | null> {
  try {
    const jpg = await sharp(await leer(url))
      .resize(LADO_FOTO_OG, LADO_FOTO_OG, { fit: "inside", withoutEnlargement: true })
      .flatten({ background: BLANCO })
      .jpeg({ quality: CALIDAD })
      .toBuffer();
    return `data:image/jpeg;base64,${jpg.toString("base64")}`;
  } catch (error) {
    console.warn(
      `Imagen OG sin foto: no se pudo leer ${url} (${error instanceof Error ? error.message : error})`,
    );
    return null;
  }
}

export async function aJpeg(imagen: ArrayBuffer): Promise<Uint8Array<ArrayBuffer>> {
  const jpg = await sharp(Buffer.from(imagen))
    .flatten({ background: BLANCO })
    .jpeg({ quality: CALIDAD })
    .toBuffer();
  return new Uint8Array(jpg);
}
