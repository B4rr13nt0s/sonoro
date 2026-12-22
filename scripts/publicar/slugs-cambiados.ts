// tsx scripts/publicar/slugs-cambiados.ts <catalog-antes.json>
//
// Compara el catálogo de antes de importar con data/catalog.json y sale con 1
// si un slug publicado cambió sin redirección en next.config.ts. Se corre desde
// la raíz del repo: next.config.ts lee data/retirados.json con process.cwd().

import { readFileSync } from "node:fs";
import path from "node:path";

import { alResumen } from "./resumen.ts";
import { slugsSinRedireccion, type ProductoSlug } from "./slugs.ts";

async function main() {
  const rutaAntes = process.argv[2];
  if (!rutaAntes) {
    console.error("Uso: tsx scripts/publicar/slugs-cambiados.ts <catalog-antes.json>");
    process.exit(1);
  }
  const leer = (ruta: string) => JSON.parse(readFileSync(ruta, "utf-8")) as ProductoSlug[];
  const antes = leer(rutaAntes);
  const despues = leer(path.join(process.cwd(), "data", "catalog.json"));

  const config = (await import("../../next.config.ts")).default;
  const redirecciones = (await config.redirects?.()) ?? [];
  const redirigidos = new Set(
    redirecciones.flatMap((r) => /^\/producto\/([^/:]+)$/.exec(r.source)?.[1] ?? []),
  );

  const cambiados = slugsSinRedireccion(antes, despues, redirigidos);
  if (cambiados.length === 0) {
    console.log("✔ Ningún slug publicado cambió");
    return;
  }
  const motivos = cambiados.map(
    (c) =>
      `El slug de ${c.nombre} (${c.sku}) cambió de ${c.antes} a ${c.despues} y no tiene ` +
      "redirección 301: agrégala en un commit aparte (CLAUDE.md § Mantenimiento) y vuelve a publicar.",
  );
  for (const motivo of motivos) console.error(`✘ ${motivo}`);
  alResumen("Un slug publicado cambió", motivos);
  process.exit(1);
}

main().catch((error: unknown) => {
  console.error(`✘ No se pudo revisar los slugs: ${(error as Error).message}`);
  process.exit(1);
});
