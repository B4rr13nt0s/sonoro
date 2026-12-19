import { notFound, redirect } from "next/navigation";

import { estadoDelAcceso, PESTANAS_ADMIN } from "@/lib/admin/acceso.ts";

// En cada petición: ver app/admin/cotizador/page.tsx.
export const dynamic = "force-dynamic";

/** /admin no tiene contenido propio: lleva a la primera pestaña. */
export default async function AdminPage() {
  if ((await estadoDelAcceso()) === "cerrada") notFound();
  redirect(PESTANAS_ADMIN[0].ruta);
}
