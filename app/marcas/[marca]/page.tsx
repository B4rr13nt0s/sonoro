import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { LogoMarca } from "@/components/catalog/LogoMarca";
import { OrdenSelector } from "@/components/catalog/OrdenSelector";
import { Pagination } from "@/components/catalog/Pagination";
import { ProductGrid } from "@/components/catalog/ProductGrid";
import { Breadcrumbs } from "@/components/layout/Breadcrumbs";
import { buildMarcaHref, hrefsDeOrden } from "@/lib/catalog/href.ts";
import {
  listAllProducts,
  listBrands,
  listCategories,
  listProducts,
  ORDEN_DEFECTO_MARCA,
  parseOrden,
  parsePagina,
  primeroDeQuery,
} from "@/lib/catalog/index.ts";
import { CATEGORIA_SISTEMAS, perteneceACategoria } from "@/lib/catalog/categorias.ts";
import { metadataPagina } from "@/lib/seo/metadata.ts";
import { masFrecuentes, textosMarca } from "@/lib/seo/textos.ts";

// Logos apaisados (de 4:1 a 7:1): con el tope de 380 px de ancho quedaban
// chicos al lado de los de proporción casi cuadrada, que se limitan por alto.
// 640 px: los archivos de public/logos/marcas/ llegan a 960 (Cerwin Vega, cuyo
// original es de 541, es la excepción y se ve un poco más suave).
const LOGOS_ANCHOS: ReadonlySet<string> = new Set([
  "memphis",
  "rockford-fosgate",
  "cerwin-vega",
  "pioneer",
  "focal",
]);

// Todas las marcas son data estática (data/brands.json, generado en build) —
// igual que categorías y productos, cualquier slug fuera de esta lista es
// 404 real.
export const dynamicParams = false;

export async function generateStaticParams() {
  const marcas = await listBrands();
  return marcas.map((marca) => ({ marca: marca.slug }));
}

export async function generateMetadata(props: PageProps<"/marcas/[marca]">): Promise<Metadata> {
  const { marca: marcaSlug } = await props.params;
  const searchParams = await props.searchParams;
  const marca = (await listBrands()).find((m) => m.slug === marcaSlug);
  if (!marca) return {};

  const categoriaSlug = primeroDeQuery(searchParams.categoria);
  const page = parsePagina(searchParams.page);
  // Mismo criterio que /catalogo/[categoria]: canonical sin `orden`, con
  // categoria/page preservados.
  const canonical = buildMarcaHref(marcaSlug, { categoria: categoriaSlug, page });

  const categoriaFiltro = categoriaSlug
    ? (await listCategories()).find((categoria) => categoria.slug === categoriaSlug)?.nombre
    : undefined;
  const productos = await listAllProducts({
    marca: marca.nombre,
    categoria: categoriaFiltro,
    activo: true,
  });
  const { titulo, descripcion } = textosMarca({
    nombre: marca.nombre,
    total: productos.length,
    // «Sistemas» no es una categoría del sitio (CLAUDE.md § Fuente de verdad).
    categorias: masFrecuentes(
      productos
        .map((producto) => producto.categoria)
        .filter((categoria) => categoria !== CATEGORIA_SISTEMAS),
    ),
    categoriaFiltro,
    page,
  });

  // Un listado vacío existe —una marca sin productos en la categoría, que el
  // propio filtro ofrece— pero no tiene nada que indexar.
  return metadataPagina({
    titulo,
    descripcion,
    ruta: canonical,
    noIndexar: productos.length === 0,
  });
}

export default async function MarcaPage(props: PageProps<"/marcas/[marca]">) {
  const { marca: marcaSlug } = await props.params;
  const searchParams = await props.searchParams;

  const marcas = await listBrands();
  const marca = marcas.find((m) => m.slug === marcaSlug);
  if (!marca) notFound();

  const todasLasCategorias = await listCategories();
  // Categorías presentes en el catálogo de ESTA marca, no las ocho del sitio
  // — un pill de categoría sin productos sería un filtro que siempre da
  // "sin resultados". Se ordenan según el orden canónico del sitio, no el
  // orden en que aparecen en el JSON.
  //
  // Con perteneceACategoria, la misma regla que el adaptador, los conteos del
  // proxy y generateMetadata: cuenta también las categoriasSecundarias de los
  // Sistemas. Con solo la categoría principal, una marca que llega a una
  // categoría únicamente por un Sistema no tenía píldora, y el enlace a esa
  // categoría mostraba «sin resultados» bajo un título que decía lo contrario.
  const productosDeLaMarca = await listAllProducts({ marca: marca.nombre, activo: true });
  const categoriasDisponibles = todasLasCategorias.filter((categoria) =>
    productosDeLaMarca.some((producto) => perteneceACategoria(producto, categoria.nombre)),
  );

  const categoriaSlugParam = primeroDeQuery(searchParams.categoria);
  const categoriaActual = categoriaSlugParam
    ? categoriasDisponibles.find((c) => c.slug === categoriaSlugParam)
    : undefined;
  // Una categoría del sitio sin productos de esta marca filtra por su nombre
  // y da un listado vacío legítimo (200 + noindex, como su metadata); un slug
  // que no existe filtra por un nombre que no matchea nada — "sin
  // resultados" en vez de mostrar el catálogo completo de la marca sin
  // filtrar por error (y el proxy ya lo respondió con 404).
  const categoriaNombre = categoriaSlugParam
    ? (categoriaActual?.nombre ??
      todasLasCategorias.find((c) => c.slug === categoriaSlugParam)?.nombre ??
      categoriaSlugParam)
    : undefined;

  const orden = parseOrden(searchParams.orden, ORDEN_DEFECTO_MARCA);
  const paginaSolicitada = parsePagina(searchParams.page);

  const { items, total, page, pageSize } = await listProducts({
    marca: marca.nombre,
    categoria: categoriaNombre,
    activo: true,
    orden,
    page: paginaSolicitada,
  });
  const totalPaginas = Math.max(1, Math.ceil(total / pageSize));
  // Respaldo: el 404 con status real lo da proxy.ts (lib/catalog/conteos.ts),
  // porque para cuando la página llega acá loading.tsx ya mandó las cabeceras
  // con 200. Esto solo asegura que, si el proxy y la página divergieran, no
  // se dibuje un listado vacío.
  if (paginaSolicitada > totalPaginas) notFound();

  return (
    <div className="flex flex-col">
      <section className="flex flex-col gap-7 px-6 pt-10 sm:px-12 sm:pt-14">
        <Breadcrumbs
          items={[
            { label: "Inicio", href: "/" },
            { label: "Marcas", href: "/marcas" },
            { label: marca.nombre },
          ]}
        />
        <div className="flex flex-col items-center gap-6">
          {/* El nombre sigue en el DOM como h1 (semántica/SEO — coincide con
              el <title> de generateMetadata) pero visualmente oculto: el
              logo va centrado y solo, sin el nombre escrito a la par. */}
          <h1 className="sr-only">{marca.nombre}</h1>
          <div
            className={`flex h-[160px] w-full items-center justify-center lg:h-[220px] ${
              LOGOS_ANCHOS.has(marca.slug) ? "max-w-[640px]" : "max-w-[380px]"
            }`}
          >
            <LogoMarca
              marca={marca}
              // En un teléfono la caja mide menos que el tope: sin el 100% el
              // logo se salía y quedaba cortado por los dos lados.
              className={`max-h-[160px] lg:max-h-[220px] ${
                LOGOS_ANCHOS.has(marca.slug) ? "max-w-[min(640px,100%)]" : "max-w-[min(380px,100%)]"
              }`}
              sizes={LOGOS_ANCHOS.has(marca.slug) ? "640px" : "380px"}
            />
          </div>
        </div>
      </section>

      <section className="flex flex-col items-start gap-4 px-6 pt-12 pb-6 sm:flex-row sm:items-end sm:justify-between sm:px-12 sm:pt-16 sm:pb-8">
        {/* El total del listado que se ve, no el de la marca entera: con
            ?categoria= el encabezado decía «110 productos» sobre una grilla
            de 25, contra el título y la descripción, que ya filtraban. */}
        <h2 className="text-26 sm:text-38 font-semibold tracking-[-0.03em]">
          {total} {total === 1 ? "producto" : "productos"}
        </h2>
        <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
          <Link
            href={buildMarcaHref(marcaSlug, { orden })}
            className={`rounded-full border px-4.5 py-3 lg:py-2 ${
              !categoriaSlugParam
                ? "border-negro bg-negro text-white"
                : "border-borde-pildora text-texto-nav"
            }`}
          >
            Todos
          </Link>
          {categoriasDisponibles.map((categoria) => (
            <Link
              key={categoria.slug}
              href={buildMarcaHref(marcaSlug, { categoria: categoria.slug, orden })}
              className={`rounded-full border px-4.5 py-3 lg:py-2 ${
                categoria.slug === categoriaSlugParam
                  ? "border-negro bg-negro text-white"
                  : "border-borde-pildora text-texto-nav"
              }`}
            >
              {categoria.nombre}
            </Link>
          ))}
          <OrdenSelector
            orden={orden}
            defecto={ORDEN_DEFECTO_MARCA}
            hrefs={hrefsDeOrden((valor) =>
              buildMarcaHref(marcaSlug, { categoria: categoriaSlugParam, orden: valor }),
            )}
          />
        </div>
      </section>

      <section className="px-6 pb-16 sm:px-12 sm:pb-22">
        <ProductGrid productos={items} />
        <Pagination
          paginaActual={page}
          totalPaginas={totalPaginas}
          hrefPara={(pagina) =>
            buildMarcaHref(marcaSlug, { categoria: categoriaSlugParam, orden, page: pagina })
          }
        />
      </section>
    </div>
  );
}
