import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EntradaAdmin, MarcoAdmin } from "@/components/admin/MarcoAdmin";
import { Cotizador } from "@/components/cotizador/Cotizador";
import { estadoDelAcceso } from "@/lib/admin/acceso.ts";
import { tarjetasBuscables } from "@/lib/catalog/buscables.ts";
import { listAllProducts } from "@/lib/catalog/index.ts";
import { metadataPagina } from "@/lib/seo/metadata.ts";

// Herramienta interna (docs/superpowers/specs/2026-11-16-cotizador-design.md):
// sin enlace en el sitio, noindex y fuera de robots.txt.
export const metadata: Metadata = metadataPagina({
  titulo: "Cotizador",
  descripcion: "Herramienta interna.",
  ruta: "/admin/cotizador",
  noIndexar: true,
});

// Se arma en cada petición, nunca en el build: sin esto, con la variable de
// entorno ausente al compilar, el notFound() de abajo quedaría horneado como
// página estática y la ruta seguiría cerrada aunque después se configurara.
export const dynamic = "force-dynamic";

export default async function CotizadorPage() {
  // El orden importa: (1) sin contraseña configurada la ruta no existe, nunca
  // queda abierta por olvido; (2) sin sesión, solo el formulario y NADA del
  // catálogo; (3) recién con sesión válida se consulta y se manda el catálogo.
  const acceso = await estadoDelAcceso();
  if (acceso === "cerrada") notFound();

  if (acceso === "formulario") return <EntradaAdmin pestana="cotizador" />;

  const tarjetas = tarjetasBuscables(await listAllProducts({ activo: true }));

  return (
    <MarcoAdmin pestana="cotizador">
      <Cotizador productos={tarjetas} />
    </MarcoAdmin>
  );
}
