import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AgregarConCantidad } from "@/components/cart/AgregarConCantidad";
import { ConsultarWhatsAppButton } from "@/components/product/ConsultarWhatsAppButton";
import { ViewProductTracker } from "@/components/analytics/ViewProductTracker";
import { PildoraDisponibilidad } from "@/components/catalog/PildoraDisponibilidad";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { ProductGallery } from "@/components/media/ProductGallery";
import { claseBoton } from "@/components/ui/boton.ts";
import { formatQ, lineaCuota } from "@/lib/format/precio.ts";
import { getProduct, listAllProducts, listBrands, listCategories } from "@/lib/catalog/index.ts";
import { buildCatalogHref, buildMarcaHref } from "@/lib/catalog/href.ts";
import { RETIRADOS_A_410, retiradoPorSlug } from "@/lib/catalog/retirados.ts";
import { buildProductJsonLd } from "@/lib/seo/product.ts";
import { jsonLdScriptProps } from "@/lib/seo/jsonLd.ts";
import { absoluteUrl } from "@/lib/seo/site.ts";
import { metadataPagina } from "@/lib/seo/metadata.ts";
import { textosProducto } from "@/lib/seo/textos.ts";

// El catálogo entero es data estática generada en build (scripts/import-catalog.ts
// → data/catalog.json) — todo slug válido se conoce de antemano, igual que
// las categorías. Cualquier slug fuera de esta lista es 404 real, no una
// página armada al vuelo.
export const dynamicParams = false;

export async function generateStaticParams() {
  const productos = await listAllProducts();
  // Los retirados sin fila también: sin su slug aquí, dynamicParams = false
  // los dejaría en 404 en vez de 410.
  return [...productos.map((p) => p.slug), ...RETIRADOS_A_410.map((r) => r.slug)].map((slug) => ({
    slug,
  }));
}

function ProductoRetirado({
  nombre,
  categoria,
  categoriaSlug,
}: {
  nombre: string;
  categoria?: string;
  categoriaSlug?: string;
}) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-6 px-6 py-24 text-center">
      <div className="text-texto-terciario font-mono text-[11px] tracking-[0.14em] uppercase">
        Producto ya no disponible
      </div>
      <h1 className="text-40 max-w-[520px] font-semibold tracking-[-0.03em]">
        {nombre} ya no está a la venta
      </h1>
      <p className="text-texto-secundario max-w-[440px] text-[17px]">
        Este producto dejó de venderse en Sonoro. Puede seguir viendo el resto del catálogo.
      </p>
      {/* claseBoton, igual que la 404: escritas a mano, estas clases ya se
          habían apartado del par de botones del sitio (otro borde, sin la
          escala del hover). */}
      <div className="flex w-full max-w-[480px] flex-col gap-3 pt-2 sm:flex-row">
        {categoriaSlug ? (
          <Link href={`/catalogo/${categoriaSlug}`} className={claseBoton("principal")}>
            Ver {categoria}
          </Link>
        ) : (
          <Link href="/catalogo" className={claseBoton("principal")}>
            Ver el catálogo
          </Link>
        )}
        <Link href="/" className={claseBoton("secundario")}>
          Ir a Inicio
        </Link>
      </div>
    </div>
  );
}

export async function generateMetadata(props: PageProps<"/producto/[slug]">): Promise<Metadata> {
  const { slug } = await props.params;
  const producto = await getProduct(slug);
  const retirado = retiradoPorSlug(slug);
  if (!producto && !retirado) return {};

  // activo === false (o retirado sin fila): proxy.ts ya fuerza el status 410
  // para esta URL — acá solo evitamos que Google indexe el título/descripción
  // del producto como si siguiera a la venta.
  if (!producto || !producto.activo) {
    // La vista previa de un enlace viejo tiene que decir lo mismo que la
    // página: sin su propio openGraph heredaba el título y la descripción
    // genéricos del sitio, junto a la tarjeta del producto.
    const descripcion = `${producto?.nombre ?? retirado?.nombre} ya no está a la venta en Sonoro.`;
    return {
      title: "Producto ya no disponible",
      description: descripcion,
      robots: { index: false, follow: false },
      openGraph: { title: "Producto ya no disponible", description: descripcion },
    };
  }

  return metadataPagina({
    ...textosProducto(producto),
    ruta: `/producto/${slug}`,
    // El opengraph-image.tsx de esta misma carpeta pone la imagen propia de
    // la ficha: pasar también la de por defecto sería declarar dos.
    conImagenPropia: true,
  });
}

export default async function ProductoPage(props: PageProps<"/producto/[slug]">) {
  const { slug } = await props.params;
  const producto = await getProduct(slug);
  if (!producto) {
    const retirado = retiradoPorSlug(slug);
    if (retirado) return <ProductoRetirado nombre={retirado.nombre} />;
    notFound();
  }

  // Agotado invierte la jerarquía de los dos botones de acción: agregar al
  // carrito algo que no hay no lleva a ninguna parte, y preguntar sí.
  const agotado = producto.disponibilidad === "agotado";

  // Se resuelven una sola vez y sirven a las dos ramas de abajo: la de
  // producto inactivo (link "Ver {categoría}") y la de breadcrumbs del
  // producto activo (CLAUDE.md § Breadcrumbs: "en ficha de producto
  // terminan en la marca, no en el nombre del producto").
  const [categorias, marcas] = await Promise.all([listCategories(), listBrands()]);
  const categoriaSlug = categorias.find((c) => c.nombre === producto.categoria)?.slug;
  const marcaSlug = marcas.find((m) => m.nombre === producto.marca)?.slug;

  // activo === false (CLAUDE.md § Mantenimiento del catálogo): la fila
  // nunca se borra, así que el slug sigue existiendo y sigue
  // pre-renderizado — pero no es un 404. proxy.ts pone el status en 410;
  // esta rama solo decide qué HTML se manda con ese status.
  if (!producto.activo) {
    return (
      <ProductoRetirado
        nombre={producto.nombre}
        categoria={producto.categoria}
        categoriaSlug={categoriaSlug}
      />
    );
  }

  // specsDestacadas es SIEMPRE 3 (ProductoSchema lo exige) — el "Código" es
  // la cuarta tarjeta, derivado de sku, no vive en el arreglo (CLAUDE.md §
  // Esquema de producto). specsDestacadas y specsFicha se pintan en el
  // orden del arreglo, sin reordenar.
  const tarjetas = [...producto.specsDestacadas, { etiqueta: "Código", valor: producto.sku }];

  // CLAUDE.md § Breadcrumbs: "en ficha de producto terminan en la marca, no en
  // el nombre del producto" — a diferencia de /catalogo/[categoria] y
  // /marcas/[marca], ningún segmento acá es "la página actual" (esta es la
  // ficha del producto, no la de categoría ni la de marca), así que los tres
  // son navegables.
  const migas = [
    { label: "Inicio", href: "/" },
    {
      label: producto.categoria,
      href: categoriaSlug ? buildCatalogHref(categoriaSlug, {}) : undefined,
    },
    {
      label: producto.marca,
      href: marcaSlug ? buildMarcaHref(marcaSlug, {}) : undefined,
    },
  ];

  return (
    <div className="flex flex-col">
      <script {...jsonLdScriptProps(buildProductJsonLd(producto))} />
      <ViewProductTracker
        sku={producto.sku}
        nombre={producto.nombre}
        precioCents={producto.precioCents}
      />
      {/* Rejilla de dos columnas y dos filas (escritorio): la foto cuadrada
          y el panel de información arriba; abajo, la fila de miniaturas junto
          al bloque de envío. Esa segunda fila toma el alto del bloque de
          envío, así que el borde inferior de la foto coincide con su línea
          superior y el de las miniaturas con el fondo de la columna. En móvil
          todo se apila en este orden. El ancho máximo y los márgenes dejan el
          contenido centrado, no pegado a las orillas. */}
      <div className="mx-auto grid w-full max-w-[1520px] grid-cols-1 gap-x-12 px-6 py-8 sm:px-12 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)] lg:gap-x-20">
        {/* Móvil: la ruta va ARRIBA de las fotos (pedido del negocio,
            noviembre de 2026). En escritorio esta copia no se dibuja y la ruta
            sigue donde estaba, en el panel de información. Son dos copias
            porque la rejilla apila en el orden del documento y el panel viene
            después de la galería; solo una se ve a la vez (`hidden`/`lg:hidden`
            las sacan del árbol de accesibilidad) y solo la del panel lleva el
            JSON-LD. */}
        <div className="pb-4 lg:hidden">
          <Breadcrumbs items={migas} conJsonLd={false} />
        </div>

        <ProductGallery imagenes={producto.imagenes} nombre={producto.nombre} />

        <div className="flex flex-col gap-5 pt-6 lg:col-start-2 lg:row-start-1 lg:pt-3">
          <div className="hidden lg:block">
            <Breadcrumbs items={migas} />
          </div>

          <h1 className="text-40 leading-[1.1] font-semibold tracking-[-0.03em]">
            {producto.nombre}
          </h1>

          <div className="flex flex-col gap-1 pt-1">
            <div className="flex flex-wrap items-center gap-3">
              {/* Los dos precios van juntos, alineados por la base. */}
              <div className="flex flex-wrap items-baseline gap-x-3">
                <div className="text-34 font-semibold tracking-[-0.03em]">
                  {formatQ(producto.precioCents)}
                </div>
                {producto.precioAntesCents !== undefined && (
                  <s className="text-texto-terciario text-22 tracking-[-0.02em]">
                    {/* El tachado no lo anuncian todos los lectores de pantalla. */}
                    <span className="sr-only">Precio anterior: </span>
                    {formatQ(producto.precioAntesCents)}
                  </s>
                )}
              </div>
              {/* Junto al precio, no abajo del todo: es lo que decide si
                  tiene sentido seguir leyendo, y explica por qué el botón
                  principal puede ser «Consultar por WhatsApp». Sin color de
                  acento (CLAUDE.md § Sistema visual) — el contorno y las
                  versalitas en mono bastan para que no se confunda con el
                  precio. */}
              <PildoraDisponibilidad disponibilidad={producto.disponibilidad} />
            </div>
            <div className="text-texto-secundario text-[14px]">
              {lineaCuota(producto.precioCents)} · IVA incluido
            </div>
          </div>

          {/* Las variantes no son selectores (CLAUDE.md § reglas): tamaño e
              impedancia se muestran como datos junto al Código, nunca como
              opciones desplegables — este producto YA es el D2 de 12", no
              hay nada que elegir aquí. */}
          <div className="grid grid-cols-2 gap-2.5 pt-1">
            {tarjetas.map((spec, indice) => (
              <div
                key={`${indice}-${spec.etiqueta}`}
                className="rounded-field border-borde-tarjeta flex flex-col gap-1 border px-4.5 py-4"
              >
                <div className="text-texto-terciario font-mono text-[10px] tracking-[0.14em] uppercase">
                  {spec.etiqueta}
                </div>
                <div className="text-[17px] font-semibold tracking-[-0.01em]">{spec.valor}</div>
              </div>
            ))}
          </div>

          {/* Con el producto agotado se invierte la jerarquía: agregar al
              carrito no se puede —el botón queda gris, deshabilitado y dice
              «Agotado» (AgregarConCantidad)— y preguntar sí. Los dos botones
              siguen presentes en ambos casos; lo que cambia es cuál se lee
              primero. */}
          {/* El botón principal va PRIMERO, no solo relleno de negro: el
              orden del DOM es el que siguen el teclado y el lector de
              pantalla, así que invertir solo el color dejaría la acción
              principal en segundo lugar para quien no ve el contraste.
              Apilados, no lado a lado: la columna de la ficha mide ~370px,
              así que en dos columnas los dos textos envuelven a dos líneas
              y el botón principal deja de leerse de un golpe. */}
          <div className="flex flex-col gap-3 pt-2">
            {agotado ? (
              <>
                <ConsultarWhatsAppButton
                  producto={producto}
                  url={absoluteUrl(`/producto/${producto.slug}`)}
                  variante="principal"
                />
                <AgregarConCantidad producto={producto} variante="secundario" />
              </>
            ) : (
              <>
                <AgregarConCantidad producto={producto} variante="principal" />
                <ConsultarWhatsAppButton
                  producto={producto}
                  url={absoluteUrl(`/producto/${producto.slug}`)}
                  variante="secundario"
                />
              </>
            )}
          </div>
        </div>

        <div className="border-borde-nav mt-5 flex flex-col gap-2.5 border-t pt-5 lg:col-start-2 lg:row-start-2 lg:mt-0">
          <div className="text-texto-secundario flex flex-col gap-2.5 text-[14px]">
            <div className="flex justify-between gap-4">
              <span>Envíos a todo el país</span>
              <span className="text-negro text-right">
                El tiempo de entrega varía según el departamento
              </span>
            </div>
            <div className="flex justify-between gap-4">
              <span>Pagos</span>
              <span className="text-negro">Hasta 6 pagos precio contado.</span>
            </div>
          </div>
          <div className="text-texto-terciario font-mono text-[11px]">
            Aplican restricciones según destino y volumen del pedido.
          </div>
        </div>
      </div>

      <section className="bg-negro text-white">
        <div className="mx-auto flex w-full max-w-[1520px] flex-col gap-10 px-6 py-14 sm:px-12 sm:py-20">
          <div className="flex flex-col gap-3">
            <h2 className="text-34 font-semibold tracking-[-0.025em]">Ficha técnica</h2>
            <p className="text-texto-sobre-negro max-w-[620px] text-[16px] leading-[1.55]">
              {producto.descripcionCorta}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-x-16 sm:grid-cols-2">
            {/* La key lleva el índice: specsFicha no exige etiquetas únicas
              (lib/comparador/tabla.ts cuenta los casos que ya existieron), y
              dos filas con la misma key hacen que React pierda una. El
              arreglo es fijo por render, así que el índice es estable. */}
            {producto.specsFicha.map((spec, indice) => (
              <div
                key={`${indice}-${spec.etiqueta}`}
                className="border-borde-sobre-negro flex justify-between gap-6 border-t py-4 text-[15px]"
              >
                <span className="text-texto-sobre-negro">{spec.etiqueta}</span>
                {/* A la derecha también cuando el valor se parte en varias
                  líneas: con justify-between solo la caja va a la derecha, el
                  texto de adentro seguía alineado a la izquierda. */}
                <span className="text-right">{spec.valor}</span>
              </div>
            ))}
          </div>
          <div className="text-texto-terciario-sobre-negro font-mono text-[11px]">
            Datos publicados por el fabricante.
          </div>
        </div>
      </section>
    </div>
  );
}
