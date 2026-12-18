// Cotizador privado: su acceso es el de lib/accesoPrivado.ts con su cookie, su
// variable (COTIZADOR_PASSWORD) y su ruta. La decisión en sí (`estadoAcceso`)
// vive en ./sesion.ts, pura y probada; la página es quien la llama, y las
// acciones solo comprueban la contraseña (`entrar`) o borran la cookie de
// quien las invoca (`salir`).
import { ACCESO_COTIZADOR, estadoDelAcceso as estadoDelAccesoPrivado } from "../accesoPrivado.ts";
import type { EstadoAcceso } from "./sesion.ts";

/**
 * Lee la cookie ANTES de decidir: así la página es siempre dinámica y el 404
 * de `cerrada` nunca queda horneado en el build.
 */
export async function estadoDelAcceso(): Promise<EstadoAcceso> {
  return estadoDelAccesoPrivado(ACCESO_COTIZADOR);
}
