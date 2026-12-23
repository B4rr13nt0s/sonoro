// Las pruebas usan productos reales del catálogo. Con un código fijo, marcarlo
// agotado o inactivo en la hoja publicaba bien y dejaba el CI siguiente en
// rojo, sin que nada del sitio estuviera roto.
import { readFileSync } from "node:fs";

export interface ProductoE2E {
  sku: string;
  slug: string;
  nombre: string;
  marca: string;
  categoria: string;
  precioCents: number;
  activo: boolean;
  disponibilidad: "disponible" | "bajo_pedido" | "agotado";
}

export const CATALOGO = JSON.parse(readFileSync("data/catalog.json", "utf-8")) as ProductoE2E[];

/** El preferido si está disponible; si no, otro disponible que cumpla lo mismo. */
export function disponible(preferido: string, cumple: (p: ProductoE2E) => boolean): ProductoE2E {
  const sirve = (p: ProductoE2E) => p.activo && p.disponibilidad === "disponible" && cumple(p);
  const producto = CATALOGO.find((p) => p.sku === preferido && sirve(p)) ?? CATALOGO.find(sirve);
  if (!producto) throw new Error(`No hay un producto disponible que sustituya a ${preferido}`);
  return producto;
}

/** La marca preferida si tiene algo disponible en cada categoría; si no, otra que sí. */
export function marcaCon(preferida: string, categorias: readonly string[]): string {
  const tiene = (marca: string) =>
    categorias.every((categoria) =>
      CATALOGO.some(
        (p) =>
          p.activo &&
          p.disponibilidad === "disponible" &&
          p.marca === marca &&
          p.categoria === categoria,
      ),
    );
  const marca = [preferida, ...CATALOGO.map((p) => p.marca)].find(tiene);
  if (!marca) throw new Error(`Ninguna marca tiene ${categorias.join(" y ")} disponibles`);
  return marca;
}

/** Para meter un nombre o un código en una expresión regular. */
export const escapar = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
