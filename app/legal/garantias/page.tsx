import type { Metadata } from "next";

import { LegalPage } from "@/components/legal/LegalPage";
import {
  GARANTIA_ALCANCE,
  GARANTIA_ANULA,
  GARANTIA_PLAZO,
  GARANTIA_TERCEROS,
  INSTALACION,
} from "@/lib/politicas.ts";
import { metadataPagina } from "@/lib/seo/metadata.ts";

const TITULO = "Garantías";
const DESCRIPCION = "Alcance, plazo y exclusiones de la garantía de fábrica en Sonoro.";

export const metadata: Metadata = metadataPagina({
  titulo: TITULO,
  descripcion: DESCRIPCION,
  ruta: "/legal/garantias",
});

export default function GarantiasPage() {
  return (
    <LegalPage
      etiqueta="Legal"
      titulo="Garantías"
      actualizado="Última actualización: 18 de diciembre de 2026"
      secciones={[
        {
          titulo: "Alcance",
          parrafos: [GARANTIA_ALCANCE],
        },
        {
          titulo: "Plazo",
          parrafos: [GARANTIA_PLAZO],
        },
        // El proceso de reclamo (qué se pide, cómo se gestiona) no está
        // definido: no se escribe uno hasta que el negocio lo confirme.
        {
          titulo: "Instalación",
          parrafos: [
            INSTALACION,
            "Al cerrar el pedido se te informa si el producto o los productos que llevas requieren una instalación básica o una más compleja.",
          ],
        },
        {
          titulo: "Qué anula la garantía",
          parrafos: [GARANTIA_ANULA, GARANTIA_TERCEROS],
        },
        {
          titulo: "Cambios a esta página",
          parrafos: [
            "Esta página puede actualizarse conforme se confirmen condiciones adicionales de garantía. La fecha de la última actualización aparece al inicio de esta página.",
          ],
        },
      ]}
    />
  );
}
