// Lo que las herramientas del bot consultan: el catálogo activo como lo busca
// /buscar, la ficha completa de cada producto y los datos del selector de
// vehículos. Todo por lib/catalog/ y lib/vehiculos/ (CLAUDE.md § Datos), y
// armado UNA vez por proceso: el catálogo es estático entre deploys.
import type { ProductoBuscable } from "../busqueda/busqueda.ts";
import { tarjetasBuscables } from "../catalog/buscables.ts";
import { listAllProducts, listBrands } from "../catalog/index.ts";
import type { Brand, Producto } from "../catalog/types.ts";
import { nombresAmbiguos } from "../chat/vehiculo.ts";
import { leerVehiculos } from "../vehiculos/archivo.ts";
import { armarDatosVehiculos } from "../vehiculos/datos.ts";
import type { DatosVehiculos, Vehiculo } from "../vehiculos/types.ts";

export interface ContextoBot {
  /** Los productos activos, como los busca /buscar (agotados incluidos). */
  productos: ProductoBuscable[];
  datosVehiculos: DatosVehiculos;
  marcas: Brand[];
  /** Modelos y marcas de vehículo que, escritos solos, son también un producto. */
  ambiguos: Set<string>;
  /**
   * La ficha completa de cada producto activo, por sku: `specsFicha`,
   * `descripcionCorta` y `precioAntesCents` no viajan en la tarjeta buscable.
   */
  fichas: ReadonlyMap<string, Producto>;
}

let contexto: Promise<ContextoBot> | null = null;

/** El contexto a partir de datos ya leídos (las pruebas lo arman con datos fijos). */
export function armarContextoBot(
  todos: Producto[],
  vehiculos: Vehiculo[],
  marcas: Brand[],
): ContextoBot {
  // Los vehículos se arman con el catálogo ENTERO, como /buscar/vehiculos.json:
  // armarDatosVehiculos ya deja fuera lo inactivo y lo agotado.
  const activos = todos.filter((p) => p.activo);
  const productos = tarjetasBuscables(activos);
  const datosVehiculos = armarDatosVehiculos(vehiculos, todos);
  return {
    productos,
    datosVehiculos,
    marcas,
    ambiguos: nombresAmbiguos(datosVehiculos.vehiculos, productos),
    fichas: new Map(activos.map((p) => [p.sku, p])),
  };
}

async function armar(): Promise<ContextoBot> {
  const [vehiculos, todos, marcas] = await Promise.all([
    leerVehiculos(),
    listAllProducts(),
    listBrands(),
  ]);
  return armarContextoBot(todos, vehiculos, marcas);
}

/** Memorizada por proceso. Si falla, el siguiente llamado vuelve a intentar. */
export function cargarContextoBot(): Promise<ContextoBot> {
  if (!contexto) {
    contexto = armar().catch((error: unknown) => {
      contexto = null;
      throw error;
    });
  }
  return contexto;
}
