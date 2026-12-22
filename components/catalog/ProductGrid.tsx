import { ProductCard } from "@/components/catalog/ProductCard";
import type { ProductoTarjeta } from "@/lib/catalog/index.ts";
import type { Spec } from "@/lib/catalog/types.ts";

// Rejilla de tarjetas de producto — CLAUDE.md § Patrones que se repiten no
// define estados de carga ni vacío (el handoff es estático), así que los
// agregamos aquí: `loading` cubre la espera de un fetch/filtro client-side,
// `productos.length === 0` cubre un filtro sin resultados.
//
// Seis por fila desde 1280px (`xl:`), donde cada tarjeta mide ~184px: a 1024px
// seis tarjetas bajarían de 140px y el nombre se partiría en cinco o seis
// líneas, así que ahí siguen siendo cuatro.
// Exportada para el selector de vehículos de /buscar, que necesita la misma
// rejilla con una línea de estado debajo de cada tarjeta.
export const CLASES_GRID = "grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-6";

type ProductGridProps = {
  productos: ProductoTarjeta[];
  loading?: boolean;
  skeletonCount?: number;
  emptyMessage?: string;
  /** Por sku, las specs que muestran el dato que pidió la búsqueda (/buscar). */
  destacadas?: Readonly<Record<string, readonly Spec[]>>;
};

export function ProductGrid({
  productos,
  loading = false,
  skeletonCount = 8,
  emptyMessage = "No encontramos productos con estos filtros.",
  destacadas,
}: ProductGridProps) {
  if (loading) {
    return (
      <div className={CLASES_GRID} aria-busy="true" aria-live="polite">
        {Array.from({ length: skeletonCount }, (_, indice) => (
          <ProductCardSkeleton key={indice} />
        ))}
      </div>
    );
  }

  if (productos.length === 0) {
    return (
      <div className="border-borde-tarjeta rounded-card-lg flex flex-col items-center gap-2 border border-dashed px-6 py-16 text-center">
        <div className="text-texto-terciario font-mono text-[11px] tracking-[0.14em] uppercase">
          Sin resultados
        </div>
        <p className="text-texto-secundario text-[15px]">{emptyMessage}</p>
      </div>
    );
  }

  return (
    <div className={CLASES_GRID}>
      {productos.map((producto, indice) => (
        <ProductCard
          key={producto.sku}
          producto={producto}
          destacar={destacadas?.[producto.sku]}
          prioridad={indice === 0}
        />
      ))}
    </div>
  );
}

function ProductCardSkeleton() {
  return (
    <div
      className="rounded-card border-borde-tarjeta flex animate-pulse flex-col overflow-hidden border bg-white"
      aria-hidden="true"
    >
      <div className="p-3 pb-0">
        <div className="bg-fondo-alt rounded-field aspect-square" />
      </div>
      <div className="flex flex-col gap-2 p-4">
        <div className="bg-fondo-alt h-2.5 w-16 rounded-full" />
        <div className="bg-fondo-alt h-3.5 w-4/5 rounded-full" />
        <div className="bg-fondo-alt h-3.5 w-3/5 rounded-full" />
        <div className="bg-fondo-alt h-3 w-3/5 rounded-full" />
      </div>
    </div>
  );
}
