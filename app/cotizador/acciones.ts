"use server";

// Entrar y salir del cotizador privado
// (docs/superpowers/specs/2026-11-16-cotizador-design.md § Acceso). La cookie,
// su firma y la espera ante un fallo viven en lib/accesoPrivado.ts.
import { redirect } from "next/navigation";

import {
  ACCESO_COTIZADOR,
  entrarPrivado,
  salirPrivado,
  type EstadoEntrada,
} from "@/lib/accesoPrivado.ts";

export async function entrar(_estado: EstadoEntrada, datos: FormData): Promise<EstadoEntrada> {
  const intento = datos.get("contrasena");
  // Lo que no es texto cuenta como contraseña vacía: falla y espera igual.
  if (!(await entrarPrivado(ACCESO_COTIZADOR, typeof intento === "string" ? intento : ""))) {
    return { error: "Contraseña incorrecta." };
  }
  redirect("/cotizador");
}

export async function salir(): Promise<void> {
  await salirPrivado(ACCESO_COTIZADOR);
  redirect("/cotizador");
}
