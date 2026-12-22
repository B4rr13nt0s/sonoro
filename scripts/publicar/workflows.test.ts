// Condiciones de los procesos de publicar que no se ven al leerlos de
// pasada (revisión final de diciembre de 2026):
//   - checkout de `main` y no del commit en que se pulsó el botón: una
//     ejecución que esperó en la cola publicar-datos partía del main viejo y su
//     push se rechazaba.
//   - el «sin cambios» ignora el .xlsx: cada export de Drive arma un zip con
//     otras fechas, y sin eso cada pulsación hacía un commit y un deploy aunque
//     los datos fueran iguales.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const leer = (archivo: string) =>
  readFileSync(path.join(RAIZ, ".github", "workflows", archivo), "utf-8");

for (const archivo of ["publicar-catalogo.yml", "publicar-vehiculos.yml"]) {
  // Sin `queue: max` GitHub deja UNA sola ejecución en espera: la siguiente
  // pulsación cancelaba la que esperaba, y esa publicación se perdía.
  test(`${archivo}: las pulsaciones esperan en cola sin cancelarse`, () => {
    const bloque = /^concurrency:\n((?: .*\n)+)/m.exec(leer(archivo))?.[1] ?? "";
    assert.match(bloque, /^  group: publicar-datos$/m);
    assert.match(bloque, /^  queue: max$/m);
    assert.doesNotMatch(bloque, /cancel-in-progress: true/);
  });

  test(`${archivo}: hace checkout de main`, () => {
    assert.match(leer(archivo), /uses: actions\/checkout@v4\n\s+with:\n\s+ref: main\n/);
  });

  // El sitio muestra el nombre de una marca sin logo: eso no frena a quien
  // publica (lib/catalog/marcas.test.ts). Y si algo falla, el resumen de la
  // ejecución es lo único que lee: tiene que decir qué.
  test(`${archivo}: las pruebas no se frenan por un logo y su fallo llega al resumen`, () => {
    const paso = /- name: Pruebas\n([\s\S]*?)\n\n/.exec(leer(archivo))?.[1] ?? "";
    assert.match(paso, /PUBLICANDO: "1"/);
    assert.match(paso, /set -o pipefail/);
    assert.match(paso, /GITHUB_STEP_SUMMARY/);
  });

  test(`${archivo}: «sin cambios» no cuenta el .xlsx`, () => {
    assert.match(leer(archivo), /git diff --cached --quiet -- data\/ ':!data\/source\/\*\.xlsx'/);
  });
}
