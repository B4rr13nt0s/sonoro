import Link from "next/link";

import { ProductImage } from "@/components/media/ProductImage";
import type { ProductoTarjeta } from "@/lib/catalog/index.ts";
import type { Spec } from "@/lib/catalog/types.ts";
import { etiquetaDisponibilidad } from "@/lib/catalog/disponibilidad.ts";

// CLAUDE.md § Patrones que se repiten — "Tarjeta de producto": foto cuadrada
// con margen, etiqueta mono con categoría o marca, nombre 15px/600 y
// especificación 13px gris. SIN precio ni cuota (pedido del negocio, octubre
// de 2026): el precio se ve en la ficha.
//
// La tarjeta es Server Component entera: hoy no le queda nada interactivo.
// Llevaba un <CompararToggle />, que salió con los accesos al comparador
// (ver app/layout.tsx).
//
// El <Link> no envuelve la tarjeta: se ESTIRA con `after:absolute
// after:inset-0` sobre el contenedor relativo, así toda la tarjeta es
// clicable. Se deja así —y no envolviendo— porque es lo que permite volver a
// meter un botón dentro sin romper el HTML: un <button> dentro de un <a> es
// inválido, y ese botón tiene que ir como hermano con `relative z-10` para
// quedar por encima de la capa del enlace estirado.
export function ProductCard({
  producto,
  destacar = [],
  prioridad = false,
}: {
  producto: ProductoTarjeta;
  /** La primera tarjeta de un listado: su foto no va en diferido (ProductImage). */
  prioridad?: boolean;
  /**
   * En /buscar, las specs que traen el dato que pidió la consulta («2 ohm»):
   * abren la línea gris, y la completa la primera de las otras destacadas.
   */
  destacar?: readonly Spec[];
}) {
  const especificacion = [
    ...destacar,
    ...producto.specsDestacadas.filter((spec) => !destacar.includes(spec)),
  ]
    .slice(0, 2)
    .map((spec) => spec.valor)
    .join(" · ");
  const etiquetaEstado = etiquetaDisponibilidad(producto.disponibilidad);

  return (
    <div className="rounded-card border-borde-tarjeta relative flex flex-col overflow-hidden border bg-white">
      <div className="p-3 pb-0">
        <ProductImage
          imagenes={producto.imagenes}
          nombre={producto.nombre}
          className="rounded-field aspect-square w-full"
          escala={producto.escalaFoto}
          prioridad={prioridad}
        />
      </div>
      <div className="flex flex-1 flex-col gap-1.5 p-4">
        {/* El estado va en la misma fila mono que la categoría, en negro
            contra el gris: no suma alto a la tarjeta y se ve antes de
            entrar a la ficha. La categoría sola se mantiene igual en los
            319 productos disponibles. */}
        <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] tracking-[0.14em] uppercase">
          <span className="text-texto-terciario">{producto.categoria}</span>
          {etiquetaEstado ? (
            <>
              <span className="text-texto-terciario" aria-hidden="true">
                ·
              </span>
              <span className="text-negro">{etiquetaEstado}</span>
            </>
          ) : null}
        </div>
        <Link
          href={`/producto/${producto.slug}`}
          className="text-[15px] leading-tight font-semibold tracking-[-0.01em] after:absolute after:inset-0"
        >
          {producto.nombre}
        </Link>
        <div className="text-texto-secundario text-[13px]">{especificacion}</div>
      </div>
    </div>
  );
}
