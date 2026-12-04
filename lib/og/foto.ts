// La foto del producto dentro de la imagen OG, y la imagen OG como JPG.
//
// Dos conversiones, las dos por lo mismo —que WhatsApp muestre la tarjeta—:
// las fotos del catálogo son WebP, que el motor de ImageResponse no dibuja de
// forma fiable, así que viajan como data URI JPG; y la tarjeta ya armada sale
// de ImageResponse en PNG, que con una foto adentro pesa demasiado para la
// vista grande de un enlace.
import sharp from "sharp";

// El lado del hueco de la foto en la tarjeta (opengraph-image.tsx).
export const LADO_FOTO_OG = 550;
const CALIDAD = 85;
const ESPERA_MS = 10_000;
const BLANCO = "#ffffff";

/**
 * La foto de `url` lista para un <img> de ImageResponse, o `null` si no se pudo
 * leer: una foto caída no tumba el build, la ficha sale con la tarjeta sin foto.
 */
export async function fotoParaOg(url: string, pedir: typeof fetch = fetch): Promise<string | null> {
  try {
    const respuesta = await pedir(url, { signal: AbortSignal.timeout(ESPERA_MS) });
    if (!respuesta.ok) throw new Error(`HTTP ${respuesta.status}`);

    const jpg = await sharp(Buffer.from(await respuesta.arrayBuffer()))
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
