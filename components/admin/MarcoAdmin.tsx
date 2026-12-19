// Lo que comparten las pestañas de /admin: el título, las pestañas y «Salir», o
// el formulario de contraseña. NO decide si hay sesión: eso lo hace cada página
// antes de leer nada. Y no es un layout a propósito: Next no vuelve a correr un
// layout al navegar entre sus páginas, así que ahí no se protege nada.
import Link from "next/link";
import type { ReactNode } from "react";

import { entrar, salir } from "@/app/admin/acciones.ts";
import { FormularioEntrada } from "@/components/admin/FormularioEntrada";
import { PESTANAS_ADMIN, type PestanaAdmin } from "@/lib/admin/acceso.ts";

const TITULO = "text-40 sm:text-48 font-semibold tracking-[-0.035em]";

export function EntradaAdmin({ pestana }: { pestana: PestanaAdmin }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-8 px-6 py-16 sm:px-12">
      <h1 className={TITULO}>Administrador</h1>
      <FormularioEntrada accion={entrar.bind(null, pestana)} />
    </div>
  );
}

export function MarcoAdmin({ pestana, children }: { pestana: PestanaAdmin; children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <div className="flex items-center justify-between gap-4 px-6 pt-12 sm:px-12 sm:pt-16">
        <h1 className={TITULO}>Administrador</h1>
        <form action={salir.bind(null, pestana)}>
          <button type="submit" className="text-texto-secundario text-[14px]">
            Salir
          </button>
        </form>
      </div>
      {/* Enlaces y no pestañas de JS: cada una es una página con su dirección.
          Mismo dibujo que las de /buscar (PestanasBuscar). */}
      <nav aria-label="Herramientas" className="flex gap-7 px-6 pt-6 pb-8 sm:px-12 sm:pb-10">
        {PESTANAS_ADMIN.map((p) => {
          const activa = p.clave === pestana;
          return (
            <Link
              key={p.clave}
              href={p.ruta}
              prefetch={false}
              aria-current={activa ? "page" : undefined}
              className={`border-b-2 pb-2.5 text-[15px] ${
                activa
                  ? "border-negro text-negro font-medium"
                  : "text-texto-secundario border-transparent"
              }`}
            >
              {p.nombre}
            </Link>
          );
        })}
      </nav>
      {children}
    </div>
  );
}
