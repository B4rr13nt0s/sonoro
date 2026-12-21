// Los tamaños en que se sirve una foto y cómo se llaman sus archivos. Las
// copias las escribe `npm run fotos:preparar` en public/, ya reducidas: el
// sitio no pasa por el optimizador de Vercel ni por Vercel Blob, que en el
// plan gratis tienen un tope mensual y al pasarse dejaron el sitio sin fotos
// (diciembre de 2026). Esta parte es pura —sin fs— para que la usen igual
// next.config.ts, el importador, el navegador y los tests.

/**
 * Los anchos de cada foto, en píxeles. Son también los únicos que next/image
 * puede pedir (next.config.ts): agregar uno exige volver a correr
 * `fotos:preparar`, `fotos:sin-fondo` y `fotos:logos`.
 */
export const ANCHOS_FOTO = [384, 828, 1200] as const;
const ANCHO_MAYOR = ANCHOS_FOTO[ANCHOS_FOTO.length - 1];

/** Dentro de public/. */
export const CARPETA_FOTOS = "fotos/productos";

// Por puntos de código, no con localeCompare: igual en todas las máquinas.
const comparar = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * El archivo de una foto a un ancho. El hash del original va en el nombre: si
 * la foto cambia cambia la URL, y la caché inmutable nunca sirve la vieja (la
 * misma razón por la que los .glb llevan la versión en el nombre).
 */
export function nombreVariante(archivo: string, hash: string, ancho: number): string {
  return `${archivo.slice(0, archivo.lastIndexOf("."))}.${hash}-${ancho}.webp`;
}

/** La URL que va en `imagenes`: la copia mayor. Las otras salen de `urlAlAncho`. */
export function urlDeFoto(archivo: string, hash: string): string {
  return `/${CARPETA_FOTOS}/${encodeURIComponent(nombreVariante(archivo, hash, ANCHO_MAYOR))}`;
}

const SUFIJO_MAYOR = `-${ANCHO_MAYOR}.webp`;

/** La copia de `src` para `ancho`. Una imagen sin copias se devuelve igual. */
export function urlAlAncho(src: string, ancho: number): string {
  if (!src.endsWith(SUFIJO_MAYOR)) return src;
  const elegido = ANCHOS_FOTO.find((a) => a >= ancho) ?? ANCHO_MAYOR;
  return `${src.slice(0, -SUFIJO_MAYOR.length)}-${elegido}.webp`;
}

export type DiferenciasFotos = {
  /** Fotos de assets/productos/ a las que les falta alguna copia (nuevas o reemplazadas). */
  sinPreparar: string[];
  /** Copias que no salen de ninguna foto actual. */
  sobrantes: string[];
};

/** `enDisco` mapea foto original → hash; `copias` son los archivos de CARPETA_FOTOS. */
export function compararConCopias(
  enDisco: ReadonlyMap<string, string>,
  copias: ReadonlySet<string>,
): DiferenciasFotos {
  const esperadas = new Set<string>();
  const sinPreparar: string[] = [];
  for (const [archivo, hash] of enDisco) {
    const nombres = ANCHOS_FOTO.map((ancho) => nombreVariante(archivo, hash, ancho));
    nombres.forEach((nombre) => esperadas.add(nombre));
    if (nombres.some((nombre) => !copias.has(nombre))) sinPreparar.push(archivo);
  }
  return {
    sinPreparar: sinPreparar.sort(comparar),
    sobrantes: [...copias].filter((nombre) => !esperadas.has(nombre)).sort(comparar),
  };
}

export function alertasDeFotos(d: DiferenciasFotos): string[] {
  return [
    ...d.sinPreparar.map((a) => `${a}: sin preparar para el sitio (corre npm run fotos:preparar)`),
    ...d.sobrantes.map(
      (a) =>
        `${a}: está en public/${CARPETA_FOTOS}/ pero no sale de ninguna foto (corre npm run fotos:preparar)`,
    ),
  ];
}
