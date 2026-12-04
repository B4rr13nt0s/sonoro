// OG por producto: lo que se ve al pegar el enlace en WhatsApp, el canal
// principal de difusión. Con foto, dos paneles —la foto sobre blanco y los
// datos sobre negro—; sin foto, la tarjeta negra con marca, nombre, precio y
// logo. Sale en JPG y no en el PNG de ImageResponse: con una foto adentro, el
// PNG pesa demasiado para la vista grande de un enlace
// (docs/superpowers/specs/2026-12-04-og-foto-producto-design.md).
import { ImageResponse } from "next/og";

import { formatQ } from "@/lib/format/precio.ts";
import { getProduct, listAllProducts } from "@/lib/catalog/index.ts";
import { RETIRADOS_A_410, retiradoPorSlug } from "@/lib/catalog/retirados.ts";
import { LOGO_LOCKUP_BLANCO_DATA_URI } from "@/lib/og/assets.ts";
import { aJpeg, fotoParaOg, LADO_FOTO_OG } from "@/lib/og/foto.ts";
import { OG_FONTS } from "@/lib/og/fonts.ts";

// Una semana de caché en la red de Vercel, revalidando por detrás.
//
// Sin esto la imagen se rearmaba en CADA petición —`max-age=0,
// must-revalidate`, `X-Vercel-Cache: MISS`, 2 s y 45 KB por vez— y quien
// las pide no son personas: son WhatsApp, Facebook y Google revisando
// enlaces compartidos, el canal principal del negocio (CLAUDE.md § Modelo
// de conversión). Cada revisión levantaba una función.
//
// Se pregeneran las 328 con generateStaticParams, que en Vercel es lo único
// que de verdad las saca de la función: probado en producción, ni la
// cabecera Cache-Control de next.config ni `revalidate` a secas las hacían
// cachear —tres peticiones seguidas daban las tres X-Vercel-Cache: MISS—
// porque la ruta lee el catálogo del disco en cada petición y queda
// dinámica. Pregeneradas salen de la red como cualquier archivo estático.
//
// Si cambia un precio, la tarjeta compartida puede mostrar el viejo hasta
// una semana. Es aceptable: el precio de verdad está en la ficha, a un
// clic. Si algún día no lo fuera, se baja este número.
export const revalidate = 604800;

// Solo los slugs de generateStaticParams. La configuración de segmento es
// POR ARCHIVO: el `dynamicParams = false` de la ficha (page.tsx) no cubre esta
// ruta, y sin esto cualquier slug inventado respondía 200 con una tarjeta
// genérica, se armaba en una función y quedaba en caché una semana — un
// rastreador o un curioso llenaban la caché con URLs al azar.
export const dynamicParams = false;

// Mismo conjunto que las fichas (app/producto/[slug]/page.tsx): los dados de
// baja también la llevan, y los retirados sin fila (RETIRADOS_A_410) también,
// porque un enlace viejo compartido por WhatsApp sigue mostrando su tarjeta
// aunque la página responda 410. Sin ellos, la ficha 410 declaraba un og:image
// hacia una ruta que respondía 404 (`dynamicParams = false`).
export async function generateStaticParams() {
  const productos = await listAllProducts();
  return [...productos.map((p) => p.slug), ...RETIRADOS_A_410.map((r) => r.slug)].map((slug) => ({
    slug,
  }));
}

export const alt = "Producto — Sonoro";
export const size = { width: 1200, height: 630 };
export const contentType = "image/jpeg";

const LOGO_ASPECT = 680 / 2480;
const LOGO_WIDTH = 200;
// El panel de la foto es un cuadrado del alto de la tarjeta.
const PANEL_FOTO = size.height;

export default async function Image({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const producto = await getProduct(slug);

  // Un retirado sin fila no está en el catálogo: su nombre sale del registro.
  const nombre = producto?.nombre ?? retiradoPorSlug(slug)?.nombre ?? "Sonoro";
  const marca = producto?.marca ?? "";
  // Un producto retirado no lleva precio: su tarjeta sigue saliendo en los
  // enlaces viejos compartidos por WhatsApp, y con el precio parecía que
  // seguía a la venta aunque la página responda 410.
  const precio = producto?.activo ? formatQ(producto.precioCents) : "";

  // La primera foto de la ficha. Sin foto, o si no se puede leer, `null`.
  const imagen = producto?.imagenes[0];
  const foto = imagen ? await fotoParaOg(imagen.url) : null;

  const datos = (
    <div
      style={{
        width: foto ? size.width - PANEL_FOTO : "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        backgroundColor: "#0b0b0c",
        padding: foto ? "56px" : "72px",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div
          style={{
            display: "flex",
            fontFamily: "JetBrains Mono",
            fontWeight: 400,
            fontSize: 24,
            letterSpacing: "0.14em",
            textTransform: "uppercase",
            color: "#a1a1a6",
          }}
        >
          {marca}
        </div>
        {/* Sin foto el logo va arriba a la derecha; con foto el panel es
            angosto y baja junto al precio. */}
        {foto ? null : <Logo />}
      </div>

      <div
        style={{
          display: "flex",
          fontFamily: "Inter",
          fontWeight: 600,
          fontSize: foto ? 44 : 56,
          lineHeight: 1.15,
          letterSpacing: "-0.02em",
          color: "#ffffff",
          maxWidth: foto ? "100%" : 980,
        }}
      >
        {nombre}
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
        <div
          style={{
            display: "flex",
            fontFamily: "JetBrains Mono",
            fontWeight: 500,
            fontSize: 48,
            color: "#ffffff",
          }}
        >
          {precio}
        </div>
        {foto ? <Logo /> : null}
      </div>
    </div>
  );

  const tarjeta = new ImageResponse(
    foto ? (
      <div style={{ width: "100%", height: "100%", display: "flex" }}>
        <div
          style={{
            width: PANEL_FOTO,
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#ffffff",
          }}
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- ImageResponse/satori
                no renderiza DOM real; next/image no funciona acá. */}
          <img
            src={foto}
            width={LADO_FOTO_OG}
            height={LADO_FOTO_OG}
            style={{ objectFit: "contain" }}
            alt=""
          />
        </div>
        {datos}
      </div>
    ) : (
      datos
    ),
    { ...size, fonts: OG_FONTS },
  );

  return new Response(await aJpeg(await tarjeta.arrayBuffer()), {
    headers: { "content-type": contentType },
  });
}

function Logo() {
  return (
    // ImageResponse/satori no renderiza DOM real: next/image no funciona acá
    // (patrón de los docs de Next.js).
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={LOGO_LOCKUP_BLANCO_DATA_URI}
      width={LOGO_WIDTH}
      height={LOGO_WIDTH * LOGO_ASPECT}
      alt=""
    />
  );
}
