// Prepara los logos de las marcas para la web: recorta el margen transparente
// o blanco que traen los originales (el de JBL es de 3840×2160 con el logo en
// un rincón) y los reduce. Los originales viven en assets/logos_marcas/ —
// fuera de public/, no se sirven nunca— con el nombre que les dio cada marca;
// el destino se nombra por slug: public/logos/marcas/<slug>-<ancho>.webp.
//
// Imprime las medidas finales: van a lib/catalog/marcas.ts (LOGOS), porque
// next/image las necesita para reservar el espacio sin mover la página.
import sharp from "sharp";
import fs from "node:fs";

import { escribirVariantes } from "./variantes.ts";

const ORIGEN = "assets/logos_marcas";
const DESTINO = "public/logos/marcas";
const ANCHO_MAX = 960;

// slug de la marca → archivo original.
const ARCHIVOS = {
  memphis: "memphis-logo.png",
  "rockford-fosgate": "rockford-fosgate-logo.png",
  "cerwin-vega": "cerwin-vega-logo.png",
  pioneer: "pioneer_logo.png",
  kbt: "kbt-electronics-logo.png",
  focal: "focal-logo.png",
  jbl: "jbl-logo.png",
  soundskins: "soundskins-logo.png",
};

fs.mkdirSync(DESTINO, { recursive: true });
for (const [slug, archivo] of Object.entries(ARCHIVOS)) {
  // Fondo blanco antes de recortar: el logo de JBL trae un lienzo opaco, y el
  // resto transparencia; `trim` mira el color de la esquina.
  const recortado = await sharp(`${ORIGEN}/${archivo}`)
    .trim({ threshold: 10 })
    .resize({ width: ANCHO_MAX, withoutEnlargement: true })
    .toBuffer();
  const { width, height } = await sharp(recortado).metadata();
  const bytes = await escribirVariantes(recortado, (ancho) => `${DESTINO}/${slug}-${ancho}.webp`, {
    ampliar: true,
  });
  console.log(`${slug}: ${width}x${height} (${Math.round(bytes / 1024)} KB en total)`);
}

// El logotipo del pie se dibuja a 124 px de ancho: la copia de 372 alcanza
// para una pantalla de densidad 3, y el PNG del que sale pesa 90 KB.
await sharp("public/logos/sonoro_v3/sonoro-lockup-negro.png")
  .resize({ width: 372 })
  .webp({ lossless: true })
  .toFile("public/logos/sonoro_v3/sonoro-lockup-negro-372.webp");
