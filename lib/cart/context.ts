"use client";

// Provider + hook del carrito. Compone lib/cart/reducer.ts (mutaciones),
// lib/cart/storage.ts (persistencia) y lib/cart/reconcile.ts (corrección
// contra el catálogo actual, derivada en cada render) — pero no conoce
// WhatsApp (CLAUDE.md § Modelo de conversión). El catálogo llega
// DESPUÉS de montar, y no como prop del layout: lo trae /carrito, o se baja
// cuando hay algo en el carrito (./catalogo.ts explica por qué).
//
// Sin JSX (createElement en vez de <CartContext.Provider>) a propósito: así
// el archivo es .ts, no .tsx, y lib/cart/context.test.ts puede importarlo
// bajo `node --test` sin un transform de JSX en el loader de pruebas.
import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { bajarCatalogoCarrito } from "./catalogo.ts";
import { cartReducer, type CartAction } from "./reducer.ts";
import {
  codigosConocidos,
  reconcile,
  revisarEntrada,
  SIN_CAMBIOS,
  type CambioCarrito,
} from "./reconcile.ts";
import {
  CART_STORAGE_KEY,
  leerCarrito,
  limpiarClavesViejas,
  loadCart,
  saveCart,
} from "./storage.ts";
import { itemCount, subtotalCents } from "./totals.ts";
import type { Disponibilidad } from "../catalog/types.ts";
import {
  crearCarritoVacio,
  MAX_CANTIDAD_POR_LINEA,
  type Cart,
  type CartItem,
  type CatalogoSku,
} from "./types.ts";

type NuevoItem = Pick<
  CartItem,
  "sku" | "qty" | "unitPriceCents" | "currency" | "nombreSnapshot" | "imagenSnapshot"
>;

type CartContextValue = {
  // El carrito YA CORREGIDO contra el catálogo (ver «Guardado vs. mostrado»
  // abajo): es lo que se muestra, se suma y se pide por WhatsApp.
  items: CartItem[];
  // `createdAt` del carrito — estable mientras no se llame clear() ni se
  // agregue el primer ítem de una sesión nueva. lib/whatsapp/ref.ts lo usa
  // para derivar el Ref (CLAUDE.md § Modelo de conversión: "vendedor y
  // cliente hablan del mismo pedido"), sin que lib/cart conozca WhatsApp —
  // solo expone el dato, no arma el Ref.
  createdAt: string;
  subtotalCents: number;
  itemCount: number;
  // La diferencia entre el carrito guardado y el corregido: líneas quitadas
  // por dejar de existir, quedar inactivas o agotarse, o con precio
  // actualizado. components/cart/avisos.ts arma las frases. Desaparecen
  // cuando /carrito los muestra y llama a descartarCambios().
  cambios: readonly CambioCarrito[];
  // Guarda el carrito corregido: a partir de ahí no hay diferencia que avisar.
  descartarCambios: () => void;
  // Disponibilidad ACTUAL de cada sku, del mismo catálogo que usa
  // reconcile(). El CartItem no la guarda —es un snapshot de lo que se
  // agregó, y la disponibilidad cambia—, así que /carrito la lee de acá para
  // etiquetar lo bajo pedido, y para marcarlo en el mensaje. (Lo agotado no
  // llega a /carrito: reconcile() lo quita.)
  disponibilidadPorSku: Readonly<Record<string, Disponibilidad>>;
  // Slug ACTUAL de cada sku, para enlazar la línea a su ficha (el CartItem no
  // lo guarda: el slug es permanente, pero el carrito no es el dueño del dato).
  slugPorSku: Readonly<Record<string, string>>;
  // Foto principal ACTUAL de cada sku (components/cart/CarritoView.tsx la
  // prefiere al imagenSnapshot, que envejece: ver lib/cart/foto.ts).
  fotoPorSku: Readonly<Record<string, string>>;
  // false hasta que el efecto de abajo lea localStorage — /carrito lo usa
  // para no mostrar "carrito vacío" un instante antes de que aparezca el
  // carrito real (CLAUDE.md § Modelo de conversión: localStorage no existe
  // durante SSR, así que el primer render del cliente es inevitablemente
  // vacío).
  hydrated: boolean;
  // false hasta que llega el catálogo. Mientras tanto `items` es el carrito
  // guardado SIN corregir: alcanza para el contador del nav, pero no para
  // mostrar precios ni armar un pedido — /carrito espera a que sea true.
  catalogoListo: boolean;
  // /carrito entrega acá el catálogo que trae su página.
  recibirCatalogo: (catalogo: CatalogoSku[]) => void;
  // /carrito avisa si la última descarga falló. El catálogo que queda puede ser
  // de antes de una publicación: un producto que no trae no se da por retirado.
  marcarSinDescarga: (fallo: boolean) => void;
  // Devuelve las unidades que de verdad entraron: 0 si no acepta el producto
  // —lo que reconcile() quitaría: agotado, inactivo, fuera del catálogo— o si
  // la línea ya está en el tope de 99, y menos de las pedidas si lo toca. Si el
  // catálogo todavía no llegó, la línea entra: el botón ya viene deshabilitado
  // en lo agotado, y si aun así no se puede vender, la quita reconcile(). Con
  // un booleano, 99 en el carrito + 5 decía «Has añadido 5» y lo medía así.
  addItem: (item: NuevoItem) => number;
  removeItem: (sku: string) => void;
  setQty: (sku: string, qty: number) => void;
  clear: () => void;
};

const CartContext = createContext<CartContextValue | null>(null);

// El carrito guardado vive fuera de React, en un almacén que las acciones
// leen y escriben EN EL MISMO LLAMADO, sin esperar al re-render:
//
// - Dos addItem() seguidos (doble clic) antes de renderizar veían el mismo
//   carrito viejo, y el segundo decía «Has añadido 1» aunque la línea ya
//   estuviera en el tope.
// - Guardar en localStorage desde un efecto, como antes, dejaba una ventana
//   entre el cambio y la escritura: si en ese hueco llegaba el evento
//   `storage` de otra pestaña, React corría el efecto pendiente ya con la
//   marca de «vino de otra pestaña» puesta, no guardaba el cambio local y el
//   producto recién agregado se perdía. Un manejador de eventos corre entero
//   antes que el siguiente, así que acá no hay hueco.
//
// React lo lee con useSyncExternalStore. (Un useRef hacía lo mismo, pero la
// regla react-hooks/refs no deja pasar en el contexto funciones que lo leen.)
class AlmacenCarrito {
  // Un solo objeto, reemplazado entero en cada cambio: el carrito y la marca
  // de hidratación llegan a React en el MISMO render. Con la marca en un
  // useState aparte, un frame mostraba el carrito recién leído sin corregir.
  // `ajenos`: los códigos del último carrito que llegó de otra pestaña. Van en
  // el mismo objeto para que React los vea en el mismo render que sus líneas.
  #estado: { guardado: Cart; hidratado: boolean; ajenos: readonly string[] };
  #oyentes = new Set<() => void>();
  // Lo que se hizo ANTES de leer localStorage (un clic que React reproduce
  // al hidratar la página, antes del efecto de montaje del provider). Se
  // muestra enseguida, y hidratar() lo vuelve a aplicar sobre el carrito
  // leído: sin esto, «Has añadido 1» salía y el producto desaparecía al
  // cargar el carrito real.
  #pendientes: CartAction[] = [];
  // Lo guardado lo escribió OTRA pestaña (evento `storage`) y esta no lo ha
  // tocado desde entonces. Ese carrito viene corregido contra el catálogo DE
  // ELLA: si esta pestaña, con otro catálogo (una abierta antes de un deploy),
  // guardara su propia corrección, la otra la adoptaría, la corregiría de
  // vuelta y las dos se reescribirían sin fin (190 escrituras en 40 ciclos
  // con dos /carrito a la vista). Una pestaña no corrige lo que no armó.
  #deOtraPestaña = false;

  constructor(inicial: Cart) {
    this.#estado = { guardado: inicial, hidratado: false, ajenos: [] };
  }

  leer = () => this.#estado;

  deOtraPestaña = () => this.#deOtraPestaña;

  suscribir = (oyente: () => void): (() => void) => {
    this.#oyentes.add(oyente);
    return () => this.#oyentes.delete(oyente);
  };

  /**
   * El carrito leído de localStorage, con lo pendiente aplicado encima. Solo
   * se vuelve a guardar si algo cambió: lo normalizado por leerCarrito()
   * (migración, tope, corrupto) o lo pendiente. Reescribirlo en cada carga
   * hacía que todas las demás pestañas volvieran a leer y a renderizar.
   */
  hidratar = ({ cart, normalizado }: { cart: Cart; normalizado: boolean }): void => {
    const guardado = this.#pendientes.reduce(cartReducer, cart);
    const cambio = normalizado || this.#pendientes.length > 0;
    this.#pendientes = [];
    this.#deOtraPestaña = false;
    this.#estado = { guardado, hidratado: true, ajenos: [] };
    if (cambio) saveCart(guardado);
    this.#avisar();
  };

  /**
   * Toda mutación pasa por acá. `guardar: false` es para lo que ya está
   * guardado (lo que llega de otra pestaña). Antes de hidratar no se guarda
   * nada —el carrito vacío inicial pisaría uno real—: se muestra y queda
   * pendiente para hidratar().
   */
  aplicar = (accion: CartAction, guardar: boolean): void => {
    const siguiente = cartReducer(this.#estado.guardado, accion);
    if (siguiente === this.#estado.guardado) return;
    this.#estado = {
      ...this.#estado,
      guardado: siguiente,
      ...(guardar ? {} : { ajenos: siguiente.items.map((i) => i.sku) }),
    };
    this.#deOtraPestaña = this.#estado.hidratado && !guardar;
    if (!this.#estado.hidratado) this.#pendientes.push(accion);
    else if (guardar) saveCart(siguiente);
    this.#avisar();
  };

  #avisar(): void {
    for (const oyente of this.#oyentes) oyente();
  }
}

// Guardado vs. mostrado.
//
// localStorage guarda el carrito TAL COMO LO ARMÓ EL CLIENTE, sin corregir.
// Lo que se muestra se DERIVA en cada render con reconcile() contra el
// catálogo actual, y los avisos son la diferencia entre los dos. Solo
// /carrito, al mostrar los avisos con la pestaña a la vista, guarda el
// carrito corregido (descartarCambios), y ahí la diferencia desaparece sola.
//
// Hasta septiembre de 2026 se hacía al revés: cada carga guardaba el carrito
// ya corregido, y eso borraba la evidencia de qué había cambiado. Para no
// perder los avisos había que guardarlos aparte, con su hora, una marca de
// «visto hasta» contra carreras entre pestañas, avisos solo en memoria para
// lo corregido de un carrito ajeno y una deduplicación de esos — y cada
// revisión encontraba un bug nuevo en esa maquinaria. Derivando, ninguna
// pestaña escribe correcciones por su cuenta, así que tampoco hay dos
// pestañas con catálogos distintos corrigiéndose una a la otra en bucle.
//
// Consecuencia asumida: una línea agotada queda guardada, oculta, hasta que
// /carrito la quita; si el producto vuelve antes, la línea reaparece. El
// cliente nunca vio el aviso de que se había ido, así que no hay nada que
// desdecir.
type Consultados = { skus: ReadonlySet<string>; nuevos: CatalogoSku[] };
const NADA_CONSULTADO: Consultados = { skus: new Set(), nuevos: [] };
const SIN_SKUS: readonly string[] = [];

export function CartProvider({
  catalogo: catalogoInicial,
  cargarCatalogo = bajarCatalogoCarrito,
  children,
}: {
  // Para quien ya lo tiene al montar. El layout NO lo pasa (./catalogo.ts).
  catalogo?: CatalogoSku[];
  cargarCatalogo?: () => Promise<CatalogoSku[]>;
  children: ReactNode;
}) {
  const [recibido, setRecibido] = useState<CatalogoSku[] | null>(null);
  const base = recibido ?? catalogoInicial ?? null;
  const [sinDescarga, marcarSinDescarga] = useState(false);
  // Lo que se volvió a consultar porque llegó de otra pestaña (ver abajo).
  const [consultados, setConsultados] = useState<Consultados>(NADA_CONSULTADO);
  // Estado inicial vacío tanto en el server como en el primer render del
  // cliente — localStorage no existe en el server, así que hidratar ahí
  // produciría contenido distinto entre ambos. El carrito real llega en el
  // efecto de abajo, después de montar.
  const [almacen] = useState(() => new AlmacenCarrito(crearCarritoVacio(new Date().toISOString())));
  const {
    guardado,
    hidratado: hydrated,
    ajenos,
  } = useSyncExternalStore(almacen.suscribir, almacen.leer, almacen.leer);
  const aplicar = almacen.aplicar;

  useEffect(() => {
    // localStorage no existe durante SSR ni en el primer render del
    // cliente — leerlo es inherentemente un efecto secundario que solo
    // puede correr después de montar (CLAUDE.md § Modelo de conversión:
    // "nunca crashear con un carrito viejo").
    almacen.hidratar(leerCarrito());
    limpiarClavesViejas();

    // Otra pestaña cambió el carrito. Sin esto, cada pestaña guardaba SU
    // copia y la última en escribir borraba lo que agregó la otra: abrir una
    // ficha desde un enlace de WhatsApp, agregarla, y seguir en la pestaña de
    // antes perdía ese producto al siguiente cambio. `storage` solo se
    // dispara en las OTRAS pestañas, nunca en la que escribió. Lo que llega se
    // adopta tal cual y no se vuelve a guardar: es lo que ya está guardado.
    //
    // En el MISMO efecto que la lectura, sin que corra nada entre las dos:
    // con el listener en otro efecto, a la espera del render hidratado, un
    // evento que llegaba en ese hueco se perdía y esta pestaña seguía con un
    // carrito viejo que su próxima escritura guardaba encima del de la otra.
    function alCambiarEnOtraPestaña(evento: StorageEvent) {
      if (evento.key !== CART_STORAGE_KEY && evento.key !== null) return;
      almacen.aplicar({ type: "hydrate", cart: loadCart() }, false);
    }
    window.addEventListener("storage", alCambiarEnOtraPestaña);
    return () => window.removeEventListener("storage", alCambiarEnOtraPestaña);
  }, [almacen]);

  // Una pestaña abierta antes de una publicación no conoce los productos
  // nuevos. Lo que agrega OTRA pestaña y este catálogo no trae se vuelve a
  // bajar antes de darlo por retirado; mientras tanto la línea se deja como
  // está. Si la descarga falla, no se quita.
  const porVerificar = useMemo(() => {
    if (!base) return SIN_SKUS;
    const conocidos = codigosConocidos([...base, ...consultados.nuevos]);
    return ajenos.filter((sku) => !conocidos.has(sku) && !consultados.skus.has(sku));
  }, [base, ajenos, consultados]);

  useEffect(() => {
    if (porVerificar.length === 0) return;
    let vigente = true;
    cargarCatalogo().then(
      (bajado) => {
        if (!vigente) return;
        const pedidos = new Set(porVerificar);
        setConsultados((antes) => ({
          skus: new Set([...antes.skus, ...porVerificar]),
          nuevos: [...antes.nuevos, ...bajado.filter((p) => pedidos.has(p.sku))],
        }));
      },
      () => {},
    );
    return () => {
      vigente = false;
    };
  }, [porVerificar, cargarCatalogo]);

  const catalogo = useMemo(() => {
    if (!base) return null;
    if (porVerificar.length === 0 && consultados.nuevos.length === 0 && !sinDescarga) return base;
    const precios = new Map(guardado.items.map((i) => [i.sku, i.unitPriceCents]));
    const conocidos = codigosConocidos([...base, ...consultados.nuevos]);
    const dudosos = sinDescarga
      ? guardado.items
          .map((i) => i.sku)
          .filter((sku) => !conocidos.has(sku) && !consultados.skus.has(sku))
      : SIN_SKUS;
    const sinVerificar = [...new Set([...porVerificar, ...dudosos])].map((sku): CatalogoSku => ({
      sku,
      activo: true,
      disponibilidad: "disponible",
      precioCents: precios.get(sku) ?? 0,
    }));
    // `base` al final: si ya lo trae, manda el suyo.
    return [...consultados.nuevos, ...sinVerificar, ...base];
  }, [base, porVerificar, consultados, guardado, sinDescarga]);

  // Un carrito vacío no tiene nada que corregir: quien no ha agregado nada no
  // baja el catálogo. Si falla, el contador sigue mostrando lo guardado y se
  // vuelve a intentar en la próxima carga; /carrito no depende de esto.
  const faltaCatalogo = hydrated && catalogo === null && guardado.items.length > 0;
  useEffect(() => {
    if (!faltaCatalogo) return;
    let vigente = true;
    cargarCatalogo().then(
      (bajado) => {
        if (vigente) setRecibido(bajado);
      },
      () => {},
    );
    return () => {
      vigente = false;
    };
  }, [faltaCatalogo, cargarCatalogo]);

  // Lo que se muestra: el guardado corregido contra el catálogo. Antes de
  // hidratar, o de que llegue el catálogo, no hay nada que corregir ni avisar.
  const { cart, cambios } = useMemo(
    () =>
      hydrated && catalogo
        ? reconcile(guardado, catalogo)
        : { cart: guardado, cambios: SIN_CAMBIOS },
    [guardado, catalogo, hydrated],
  );

  const disponibilidadPorSku = useMemo(
    () => Object.fromEntries((catalogo ?? []).map((p) => [p.sku, p.disponibilidad])),
    [catalogo],
  );

  const slugPorSku = useMemo(
    () =>
      Object.fromEntries(
        (catalogo ?? []).flatMap((p): [string, string][] => (p.slug ? [[p.sku, p.slug]] : [])),
      ),
    [catalogo],
  );

  const fotoPorSku = useMemo(
    () =>
      Object.fromEntries(
        (catalogo ?? []).flatMap((p): [string, string][] => (p.foto ? [[p.sku, p.foto]] : [])),
      ),
    [catalogo],
  );

  const catalogoPorSku = useMemo(
    () => (catalogo ? new Map(catalogo.map((p) => [p.sku, p])) : null),
    [catalogo],
  );

  // Corrige lo guardado AHORA, no el carrito del último render: entre ese
  // render y la llamada pudo entrar un cambio.
  const descartarCambios = useCallback(() => {
    if (!catalogo) return;
    // Un carrito que escribió otra pestaña ya viene corregido contra el
    // catálogo de ella: la corrección de ESTA pestaña se aplica en memoria pero
    // no se guarda (ver `#deOtraPestaña`), así no hay bucle entre pestañas. Sí
    // hay que aplicarla: si solo se omitiera, la diferencia seguiría ahí y los
    // avisos reaparecerían en cada visita a /carrito hasta el primer cambio
    // propio. El primer cambio propio guarda el carrito ya corregido.
    aplicar(
      { type: "hydrate", cart: reconcile(almacen.leer().guardado, catalogo).cart },
      !almacen.deOtraPestaña(),
    );
  }, [almacen, aplicar, catalogo]);

  // Lo que reconcile() quitaría no entra, aunque un botón se olvide de
  // impedirlo: la regla vive acá y no solo en la interfaz, igual que el
  // tope por línea vive en el reducer (CLAUDE.md § Modelo de conversión).
  // Antes de hidratar, la cuenta es contra lo que se ve —el carrito todavía
  // vacío—: si el guardado ya traía esa línea cerca de 99, el reducer la topa
  // igual al aplicar lo pendiente, y solo el número del aviso sale de más.
  const addItem = useCallback(
    (item: NuevoItem) => {
      if (catalogoPorSku && "motivo" in revisarEntrada(catalogoPorSku.get(item.sku))) return 0;
      const enCarrito = almacen.leer().guardado.items.find((i) => i.sku === item.sku)?.qty ?? 0;
      const agregadas = Math.min(MAX_CANTIDAD_POR_LINEA, enCarrito + item.qty) - enCarrito;
      if (agregadas <= 0) return 0;
      aplicar({ type: "add", item, now: new Date().toISOString() }, true);
      return agregadas;
    },
    [almacen, aplicar, catalogoPorSku],
  );

  const acciones = useMemo(
    () => ({
      removeItem: (sku: string) =>
        aplicar({ type: "remove", sku, now: new Date().toISOString() }, true),
      setQty: (sku: string, qty: number) =>
        aplicar({ type: "setQty", sku, qty, now: new Date().toISOString() }, true),
      clear: () => aplicar({ type: "clear", now: new Date().toISOString() }, true),
    }),
    [aplicar],
  );

  const value: CartContextValue = {
    items: cart.items,
    createdAt: cart.createdAt,
    subtotalCents: subtotalCents(cart.items),
    itemCount: itemCount(cart.items),
    cambios,
    descartarCambios,
    disponibilidadPorSku,
    slugPorSku,
    fotoPorSku,
    hydrated,
    catalogoListo: catalogo !== null,
    recibirCatalogo: setRecibido,
    marcarSinDescarga,
    addItem,
    ...acciones,
  };

  return createElement(CartContext.Provider, { value }, children);
}

export function useCart(): CartContextValue {
  const context = useContext(CartContext);
  if (!context) throw new Error("useCart debe usarse dentro de <CartProvider>");
  return context;
}
