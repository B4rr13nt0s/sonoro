"use server";

// Entrar y salir de la página de administrador
// (docs/superpowers/specs/2026-12-19-admin-design.md). La cookie, su firma y la
// espera ante un fallo viven en lib/admin/acceso.ts.
import { redirect } from "next/navigation";

import {
  abrirSesion,
  cerrarSesion,
  rutaDePestana,
  type EstadoEntrada,
  type PestanaAdmin,
} from "@/lib/admin/acceso.ts";

/** Al entrar se queda en la pestaña desde la que entró. */
export async function entrar(
  pestana: PestanaAdmin,
  _estado: EstadoEntrada,
  datos: FormData,
): Promise<EstadoEntrada> {
  const intento = datos.get("contrasena");
  // Lo que no es texto cuenta como contraseña vacía: falla y espera igual.
  if (!(await abrirSesion(typeof intento === "string" ? intento : ""))) {
    return { error: "Contraseña incorrecta." };
  }
  redirect(rutaDePestana(pestana));
}

export async function salir(pestana: PestanaAdmin): Promise<void> {
  await cerrarSesion();
  redirect(rutaDePestana(pestana));
}
