// Acceso con contraseña a la página de administrador: /admin/cotizador y
// /admin/bot (docs/superpowers/specs/2026-12-19-admin-design.md). Una sola
// contraseña (ADMIN_PASSWORD) y una sola cookie abren las dos.
//
// La decisión es pura (`estadoAcceso`, ./sesion.ts) y se prueba con node
// --test. Lo que toca la petición —leer y escribir la cookie— importa
// `next/headers` DENTRO de cada función: así este archivo se puede importar
// desde las pruebas, donde Next no existe.
import {
  COOKIE_ADMIN,
  DURACION_SESION_S,
  contrasenaConfigurada,
  contrasenaCorrecta,
  estadoAcceso,
  firmarSesion,
  type EstadoAcceso,
} from "./sesion.ts";

export type { EstadoAcceso };

/** Las pestañas, en orden. La primera es a la que lleva /admin. */
export const PESTANAS_ADMIN = [
  { clave: "cotizador", nombre: "Cotizador", ruta: "/admin/cotizador" },
  { clave: "bot", nombre: "Bot", ruta: "/admin/bot" },
] as const;

export type PestanaAdmin = (typeof PESTANAS_ADMIN)[number]["clave"];

/**
 * La ruta de una pestaña. Lo que no sea una de la lista lleva a la primera: la
 * clave llega en un POST que cualquiera puede armar, y de aquí sale un redirect.
 */
export function rutaDePestana(clave: unknown): string {
  return (PESTANAS_ADMIN.find((p) => p.clave === clave) ?? PESTANAS_ADMIN[0]).ruta;
}

/** Lo que devuelve la acción de entrada a su formulario. */
export type EstadoEntrada = { error: string | null };

type Entorno = Record<string, string | undefined>;

// Una espera fija ante cada fallo: no frena un ataque repartido, pero hace
// lento adivinar desde un solo cliente. La defensa real es el largo de la
// contraseña (./sesion.ts).
const ESPERA_FALLO_MS = 1000;

function ahoraEnSegundos(): number {
  return Math.floor(Date.now() / 1000);
}

/** ADMIN_PASSWORD, o `null` si no hay una utilizable. */
export function contrasenaAdmin(env: Entorno = process.env): string | null {
  return contrasenaConfigurada(env.ADMIN_PASSWORD);
}

// La cookie solo viaja a /admin; y con el mismo `path` se borra al salir (otro
// `path` dejaría la cookie viva).
function opcionesCookie() {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/admin",
  } as const;
}

/**
 * Lee la cookie ANTES de decidir: así la página es siempre dinámica y el 404
 * de `cerrada` nunca queda horneado en el build.
 */
export async function estadoDelAcceso(): Promise<EstadoAcceso> {
  const { cookies } = await import("next/headers");
  const cookie = (await cookies()).get(COOKIE_ADMIN)?.value;
  return estadoAcceso(process.env.ADMIN_PASSWORD, cookie, ahoraEnSegundos());
}

/** true y la cookie puesta si la contraseña es la correcta; si no, false tras la espera. */
export async function abrirSesion(contrasena: string): Promise<boolean> {
  const real = contrasenaAdmin();
  if (real === null || !contrasenaCorrecta(contrasena, real)) {
    await new Promise((resolver) => setTimeout(resolver, ESPERA_FALLO_MS));
    return false;
  }
  const { cookies } = await import("next/headers");
  (await cookies()).set(COOKIE_ADMIN, firmarSesion(real, ahoraEnSegundos()), {
    ...opcionesCookie(),
    maxAge: DURACION_SESION_S,
  });
  return true;
}

export async function cerrarSesion(): Promise<void> {
  const { cookies } = await import("next/headers");
  (await cookies()).set(COOKIE_ADMIN, "", { ...opcionesCookie(), maxAge: 0 });
}
