// Acceso con contraseña a las herramientas internas: el cotizador (/cotizador)
// y la página del bot de WhatsApp (/bot). Es el mecanismo del cotizador
// (docs/superpowers/specs/2026-11-16-cotizador-design.md § Acceso),
// generalizado: cada herramienta tiene su cookie, su variable de entorno y su
// ruta, y la firma de cada sesión lleva el nombre de su cookie, así que una
// cookie de una no abre la otra aunque las dos contraseñas sean iguales.
//
// La decisión es pura (`estadoAccesoPrivado`, lib/cotizador/sesion.ts) y se
// prueba con node --test. Lo que toca la petición —leer y escribir la cookie—
// importa `next/headers` DENTRO de cada función: así este archivo se puede
// importar desde las pruebas, donde Next no existe.
import {
  DURACION_SESION_S,
  contrasenaConfigurada,
  contrasenaCorrecta,
  estadoAcceso,
  firmarSesion,
  type EstadoAcceso,
} from "./cotizador/sesion.ts";

export type { EstadoAcceso };

export interface AccesoPrivado {
  /** Nombre de la cookie de sesión; también separa las firmas. */
  cookie: string;
  /** Variable de entorno con la contraseña (mínimo 12 caracteres; sin ella, 404). */
  variable: string;
  /** Ruta de la herramienta: la cookie solo viaja ahí. */
  ruta: string;
}

export const ACCESO_COTIZADOR: AccesoPrivado = {
  cookie: "cotizador",
  variable: "COTIZADOR_PASSWORD",
  ruta: "/cotizador",
};

export const ACCESO_BOT: AccesoPrivado = {
  cookie: "bot",
  variable: "BOT_PASSWORD",
  ruta: "/bot",
};

/** Lo que devuelven las acciones de entrada a su formulario. */
export type EstadoEntrada = { error: string | null };

type Entorno = Record<string, string | undefined>;

// Una espera fija ante cada fallo: no frena un ataque repartido, pero hace
// lento adivinar desde un solo cliente. La defensa real es el largo de la
// contraseña (lib/cotizador/sesion.ts).
const ESPERA_FALLO_MS = 1000;

export function ahoraEnSegundos(): number {
  return Math.floor(Date.now() / 1000);
}

/** La contraseña de la variable del acceso, o `null` si no hay una utilizable. */
export function contrasenaDelAcceso(a: AccesoPrivado, env: Entorno = process.env): string | null {
  return contrasenaConfigurada(env[a.variable]);
}

/** El valor de la cookie de sesión de `a`, firmado con su contraseña. */
export function firmarSesionPrivada(a: AccesoPrivado, contrasena: string, ahoraS: number): string {
  return firmarSesion(contrasena, ahoraS, a.cookie);
}

/** La decisión de la página, pura: `cerrada`, `formulario` o `abierta`. */
export function estadoAccesoPrivado(
  a: AccesoPrivado,
  env: Entorno,
  leerCookie: (nombre: string) => string | undefined,
  ahoraS: number,
): EstadoAcceso {
  return estadoAcceso(env[a.variable], leerCookie(a.cookie), ahoraS, a.cookie);
}

// La cookie solo viaja a la ruta de su herramienta; y con el mismo `path` se
// borra al salir (otro `path` dejaría la cookie viva).
function opcionesCookie(a: AccesoPrivado) {
  return {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: a.ruta,
  } as const;
}

/**
 * Lee la cookie ANTES de decidir: así la página es siempre dinámica y el 404
 * de `cerrada` nunca queda horneado en el build.
 */
export async function estadoDelAcceso(a: AccesoPrivado): Promise<EstadoAcceso> {
  const { cookies } = await import("next/headers");
  const almacen = await cookies();
  return estadoAccesoPrivado(a, process.env, (n) => almacen.get(n)?.value, ahoraEnSegundos());
}

/** true y la cookie puesta si la contraseña es la correcta; si no, false tras la espera. */
export async function entrarPrivado(a: AccesoPrivado, contrasena: string): Promise<boolean> {
  const real = contrasenaDelAcceso(a);
  if (real === null || !contrasenaCorrecta(contrasena, real)) {
    await new Promise((resolver) => setTimeout(resolver, ESPERA_FALLO_MS));
    return false;
  }
  const { cookies } = await import("next/headers");
  (await cookies()).set(a.cookie, firmarSesionPrivada(a, real, ahoraEnSegundos()), {
    ...opcionesCookie(a),
    maxAge: DURACION_SESION_S,
  });
  return true;
}

export async function salirPrivado(a: AccesoPrivado): Promise<void> {
  const { cookies } = await import("next/headers");
  (await cookies()).set(a.cookie, "", { ...opcionesCookie(a), maxAge: 0 });
}
