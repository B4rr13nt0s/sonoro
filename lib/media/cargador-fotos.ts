"use client";

// El `loader` de next/image para todo el sitio (next.config.ts): en vez de
// pedirle la foto a /_next/image, apunta a la copia ya reducida que está en
// public/. Diseño y motivo: lib/catalog/fotos.ts.
import { urlAlAncho } from "../catalog/fotos.ts";

export default function cargadorFotos({ src, width }: { src: string; width: number }): string {
  return urlAlAncho(src, width);
}
