import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { NextConfig } from "next";

import { hostsDeManifiesto, type ManifiestoFotos } from "./lib/catalog/fotos-blob.ts";

// docs/PLAN.md § Fase 0 nombra exactamente estos dominios: sonoro.gt
// canónico (apex, sin www), sonoro.com.gt y sonoro.com defensivos. No son
// secretos ni varían por entorno — son literales acá igual que cualquier
// regla de redirect, no variables de entorno.
//
// Esta regla por sí sola no hace nada hasta que el dominio esté agregado en
// Vercel (Settings → Domains): next.config.ts decide qué pasa con una
// petición una vez que ya llegó a esta app, no enruta el dominio.
const DOMINIOS_NO_CANONICOS = [
  "www.sonoro.gt",
  "sonoro.com",
  "www.sonoro.com",
  "sonoro.com.gt",
  "www.sonoro.com.gt",
];

// Cabeceras de seguridad para TODA respuesta. Vercel ya pone HSTS en el
// dominio; estas son las que faltaban.
//
// La política de contenido es a propósito PARCIAL: fija de dónde puede salir
// lo que no depende de scripts —base, formularios, plugins y quién puede
// meter el sitio en un iframe— y NO dice nada de scripts ni de estilos.
//
// OJO CON `default-src`, que es la trampa de este archivo: parece la
// directiva prudente «por defecto» y en realidad es el RESPALDO de
// `script-src` y `style-src`. Con `default-src 'self'` el navegador bloquea
// el bootstrap inline de Next, los estilos inline y Google Analytics: el
// sitio se dibuja pero no hidrata, así que nada responde — ni el carrito, ni
// el buscador, ni el carrusel. Probado en local antes de publicar.
//
// Una política de scripts de verdad necesita un nonce por respuesta, porque
// el inline es legítimo (bootstrap de Next, JSON-LD de cada ruta, GA), y
// `unsafe-inline` sería una política que se ve bien y no protege de nada. Eso
// va aparte, con proxy.ts generando el nonce; mientras tanto esto ya cierra
// el clickjacking y el secuestro de formularios.
const CABECERAS_SEGURIDAD = [
  // Sin esto el navegador puede "adivinar" que un .txt es HTML y ejecutarlo.
  { key: "X-Content-Type-Options", value: "nosniff" },
  // Al salir del sitio se manda solo el origen, no la URL completa: las de
  // listado llevan filtros en la query.
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Nada del sitio necesita cámara, micrófono, ubicación ni pagos.
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  },
  // frame-ancestors es la versión moderna de X-Frame-Options; se manda la
  // vieja también porque algunos navegadores antiguos solo entienden esa.
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  {
    key: "Content-Security-Policy",
    value: [
      "base-uri 'self'",
      "object-src 'none'",
      "form-action 'self'",
      "frame-ancestors 'self'",
      // wa.me y el resto de enlaces salientes son navegaciones, no cargas:
      // no los cubre ninguna de estas directivas.
      "upgrade-insecure-requests",
    ].join("; "),
  },
];

// Las fotos de producto viven en Vercel Blob (data/fotos-blob.json, que escribe
// `npm run fotos:subir`) y next/image solo optimiza hosts declarados. El host
// de la tienda sale del propio manifiesto: no se escribe a mano. Sin manifiesto
// (repo fresco) no hay patrones y las fotos son el placeholder. Un manifiesto
// con JSON roto sí tira el build: mejor eso que fotos sin optimizar.
function patronesDeFotos() {
  const ruta = path.join(process.cwd(), "data", "fotos-blob.json");
  const manifiesto: ManifiestoFotos = existsSync(ruta)
    ? JSON.parse(readFileSync(ruta, "utf-8"))
    : {};
  return hostsDeManifiesto(manifiesto).map((hostname) => ({
    protocol: "https" as const,
    hostname,
    pathname: "/productos/**",
    // Sin `search`, el optimizador acepta cualquier query string: cada
    // `?x=1`, `?x=2`… es una fuente distinta que optimizar y cachear, y la
    // cuota de transformaciones de imágenes se gasta sola. Las URLs de Blob no
    // llevan query.
    search: "",
  }));
}

// Las imágenes OG de producto se pregeneran en el build
// (app/producto/[slug]/opengraph-image.tsx), así que son archivos estáticos y
// esta cabecera sí les aplica: la red de Vercel las sirve cacheadas en vez de
// rearmarlas en cada revisión de WhatsApp, Facebook o Google.
const CACHE_OG = {
  key: "Cache-Control",
  value: "public, max-age=0, s-maxage=604800, stale-while-revalidate=86400",
};

// LOS LISTADOS NO SE PUEDEN CACHEAR ASÍ, y la nota queda para que nadie
// vuelva a intentarlo igual. Son públicos e iguales para todos —no hay
// sesión, el carrito vive en localStorage—, pero llevan searchParams, así que
// Next los renderiza por petición y los marca `private, no-cache, no-store`.
// Una regla de Cache-Control acá los arregla en `next start` y NO en Vercel:
// probado en producción, tres peticiones seguidas a /catalogo?page=2 dieron
// las tres X-Vercel-Cache: MISS, porque la plataforma manda su propia
// cabecera en las respuestas de función. El camino de verdad es `use cache`
// con cacheComponents (Next 16), que es un cambio de arquitectura aparte.
// Mientras tanto responden en ~0.45 s en caliente, que para un listado de
// 328 productos es aceptable.

const nextConfig: NextConfig = {
  // lib/catalog/adapters/static.ts lee data/*.json con fs.readFile, en una
  // ruta calculada en tiempo de ejecución (path.join(fileURLToPath(...),
  // "..", "..", "..")) — el rastreador de archivos de Vercel
  // (@vercel/nft) no logra seguir esa construcción dinámica y no empaqueta
  // esos JSON en las funciones serverless. No falla local (next start
  // corre contra el repo completo, no un paquete mínimo) ni en rutas
  // estáticas (se leen en build time, cuando sí hay filesystem completo) —
  // solo en rutas dinámicas (ƒ) desplegadas, en runtime real. `/*` cubre
  // cualquier ruta dinámica actual o futura que use lib/catalog.
  outputFileTracingIncludes: {
    "/*": ["data/*.json"],
  },
  // Next 16 exige declarar las calidades permitidas del optimizador de
  // imágenes: cualquier `quality` que no esté en esta lista responde 400
  // («unrestricted access could allow malicious actors to optimize more
  // qualities than you intended», docs de next/image § qualities). El
  // default es [75] a secas, así que las fotos de categorías de la portada
  // —que piden 50— salían rotas EN PRODUCCIÓN aunque en local funcionaran:
  // `next start` no aplica la lista, el optimizador de Vercel sí.
  images: {
    qualities: [50, 75],
    remotePatterns: patronesDeFotos(),
  },

  // Los .glb de public/models/ y el decoder de Draco de public/draco/ son
  // inmutables mientras no se regeneren: son binarios de contenido fijo,
  // no datos del catálogo. Consecuencia que hay que tener presente:
  // regenerar un modelo EXIGE cambiar el nombre del archivo, porque un
  // navegador que ya lo cacheó con `immutable` no lo vuelve a pedir nunca
  // (ver CLAUDE.md § Modelos 3D).
  async headers() {
    return [
      {
        source: "/models/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      // Las imágenes estáticas del carrusel NO son inmutables: llevan el nombre
      // del .glb pero se regeneran con el mismo nombre cuando cambia la luz,
      // el encuadre o el giro de reposo (scripts/carrusel/posters.mjs; el
      // giroReposo de la bocina, el subwoofer y el RCA las cambió sin renombrar
      // nada). Con `immutable`, quien ya las tenía las veía viejas un año. Va
      // DESPUÉS de la regla de /models/*: con la misma cabecera, la última gana.
      {
        source: "/models/posters/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800",
          },
        ],
      },
      {
        source: "/draco/:path*",
        headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }],
      },
      { source: "/:path*", headers: CABECERAS_SEGURIDAD },
      { source: "/producto/:slug/opengraph-image", headers: [CACHE_OG] },
    ];
  },
  async redirects() {
    // Un producto retirado que otro sustituye (data/retirados.json) conserva su
    // URL con una redirección permanente que nunca se borra (CLAUDE.md §
    // Mantenimiento del catálogo). Se lee el archivo a mano: este módulo corre
    // antes que el resto del código y no pasa por el empaquetador.
    const retirados: { slug: string; reemplazo?: string }[] = JSON.parse(
      readFileSync(path.join(process.cwd(), "data", "retirados.json"), "utf-8"),
    );
    const productosSustituidos = retirados.flatMap((r) =>
      // reemplazo === slug: cambió solo el código; la URL no se mueve.
      r.reemplazo && r.reemplazo !== r.slug
        ? [
            {
              source: `/producto/${r.slug}`,
              destination: `/producto/${r.reemplazo}`,
              permanent: true,
            },
          ]
        : [],
    );
    return [
      ...productosSustituidos,
      // El cotizador se mudó a /admin (diciembre de 2026): el marcador viejo sigue sirviendo.
      { source: "/cotizador", destination: "/admin/cotizador", permanent: true },
      ...DOMINIOS_NO_CANONICOS.map((host) => ({
        source: "/:path*",
        has: [{ type: "host" as const, value: host }],
        destination: "https://sonoro.gt/:path*",
        permanent: true,
      })),
    ];
  },
};

export default nextConfig;
