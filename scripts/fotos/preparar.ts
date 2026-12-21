// Deja las fotos de producto listas para el sitio: por cada original de
// assets/productos/ escribe en public/fotos/productos/ una copia WebP por
// ancho (lib/catalog/fotos.ts § ANCHOS_FOTO).
//
//   npm run fotos:preparar
//
// No usa red ni claves. Idempotente: una foto cuyas copias ya existen no se
// vuelve a procesar, y las copias que ya no salen de ninguna foto se borran.
// Después hay que commitear la foto original y public/fotos/.
// Si se cambia la calidad o el formato en variantes.ts, hay que borrar
// public/fotos/ y cambiar el nombre de las copias: se sirven `immutable`.
import { existsSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { CARPETA_FOTOS, compararConCopias, nombreVariante } from "../../lib/catalog/fotos.ts";
import { esNombreDeFoto } from "../../lib/catalog/photos.ts";
import { leerHashesDeFotos } from "../catalogo/fotos.ts";
import { escribirVariantes } from "./variantes.ts";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const ORIGINALES = path.join(RAIZ, "assets", "productos");
const DESTINO = path.join(RAIZ, "public", CARPETA_FOTOS);
const EN_PARALELO = 6;

async function preparar() {
  // Solo lo que parece una foto de producto: public/ es público, y un archivo
  // cualquiera dejado en la carpeta no debe acabar en una URL abierta.
  const todos = leerHashesDeFotos(ORIGINALES);
  const fotos = new Map([...todos].filter(([archivo]) => esNombreDeFoto(archivo)));
  const omitidos = [...todos.keys()].filter((archivo) => !fotos.has(archivo));
  if (omitidos.length > 0) {
    console.warn(
      `Se omiten ${omitidos.length} archivo(s) que no son «SKU_vista.jpg|jpeg|png|webp»: ${omitidos.join(", ")}`,
    );
  }
  const copias = new Set(existsSync(DESTINO) ? readdirSync(DESTINO) : []);
  // Una carpeta de originales vacía (una unidad sin montar) no significa «no
  // hay fotos»: borraría todas las copias.
  if (fotos.size === 0 && copias.size > 0) {
    throw new Error(
      `No hay fotos en ${ORIGINALES}, pero ${DESTINO} tiene copias. No se toca nada.`,
    );
  }

  const { sinPreparar, sobrantes } = compararConCopias(fotos, copias);
  let bytes = 0;
  const cola = [...sinPreparar];
  await Promise.all(
    Array.from({ length: EN_PARALELO }, async () => {
      for (let archivo = cola.shift(); archivo; archivo = cola.shift()) {
        const foto = archivo;
        // En dos pasos: `bytes += await …` lee `bytes` antes de esperar, y las
        // demás tareas en vuelo pierden su suma.
        const escritos = await escribirVariantes(path.join(ORIGINALES, foto), (ancho) =>
          path.join(DESTINO, nombreVariante(foto, fotos.get(foto)!, ancho)),
        );
        bytes += escritos;
      }
    }),
  );
  // Al final: si algo falló arriba, las copias viejas siguen en su lugar.
  for (const sobrante of sobrantes) rmSync(path.join(DESTINO, sobrante));

  console.log(
    `${sinPreparar.length} foto(s) preparada(s) (${(bytes / 1e6).toFixed(1)} MB), ` +
      `${fotos.size - sinPreparar.length} ya estaban, ${sobrantes.length} copia(s) vieja(s) borrada(s).`,
  );
}

preparar().catch((error) => {
  console.error(error);
  process.exit(1);
});
