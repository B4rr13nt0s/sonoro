// La foto de una línea del carrito. El CartItem guarda `imagenSnapshot` (la
// URL de la foto al agregar), pero esa URL envejece: las fotos vivieron en
// /productos/… y después en Vercel Blob, y un carrito de entonces traería una
// imagen rota. Lo que se muestra se deriva del catálogo, como el precio y la
// disponibilidad (CLAUDE.md § Reglas del carrito).
import { CARPETA_FOTOS } from "../catalog/fotos.ts";

/**
 * La foto del catálogo si la hay; si no, el snapshot, salvo que apunte a un
 * lugar donde las fotos ya no están (null → el componente dibuja el placeholder).
 */
export function fotoDeLinea(
  snapshot: string | null,
  fotoCatalogo: string | undefined,
): string | null {
  if (fotoCatalogo) return fotoCatalogo;
  return snapshot?.startsWith(`/${CARPETA_FOTOS}/`) ? snapshot : null;
}
