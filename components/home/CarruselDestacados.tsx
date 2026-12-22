"use client";

import {
  Children,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as EventoPuntero,
  type ReactNode,
} from "react";

import { barajar } from "./barajar.ts";
import { useMediaQuery } from "./useMediaQuery.ts";

// Carrusel de «Destacados» de la portada (CLAUDE.md § Patrones). Recibe las
// tarjetas ya dibujadas por el servidor —siguen siendo Server Components— y
// solo decide en qué orden pasan y cómo se mueven.
//
// El ORDEN es al azar en cada visita, pero se baraja en el navegador, después
// de hidratar: la portada se prerenderiza, y barajar en el servidor daría un
// HTML distinto al del cliente. El HTML trae las tarjetas en orden de
// relevancia, que es lo que ven los buscadores y quien tiene JS apagado.
//
// El movimiento es CONTINUO, de derecha a izquierda, a razón de una tarjeta
// cada MS_POR_TARJETA: todo queda quieto ESPERA_INICIAL_MS y luego corre sin
// escalones. Para que dé la vuelta sin saltos, después de la última tarjeta
// van copias de las primeras (solo en el navegador, fuera del teclado y de los
// lectores de pantalla, pero se pulsan como cualquier tarjeta): al llegar a la
// primera copia, la pista vuelve a 0 y se ve idéntica. Con el mouse encima NO
// se detiene; sí con un clic o un arrastre (que además mueve la pista). Se
// detiene —WCAG 2.2.2— con el foco del TECLADO adentro (un clic del mouse en una flecha deja el foco en el
// botón y no cuenta), con la pestaña oculta, 10 s después de cualquier gesto
// del usuario, con el botón de pausa, y del todo con prefers-reduced-motion.
const ESPERA_INICIAL_MS = 5000;
const MS_POR_TARJETA = 3000;
const PAUSA_TRAS_USO_MS = 10_000;
// Es el `gap-4` de la pista: una página es el ancho visible más una separación.
const SEPARACION_PX = 16;
// Cuántas tarjetas se copian al final: una página completa (6 en escritorio)
// para que no se vea hueco al dar la vuelta, y otra para las flechas.
const COPIAS = 14;
// Diferencia con lo que escribió el bucle a partir de la cual se asume que el
// usuario movió la pista por su cuenta (el navegador redondea el desplazamiento).
const TOLERANCIA_PX = 2;
// Un cuadro más largo que esto (pestaña en segundo plano) no se recupera: el
// carrusel seguiría desde donde quedó y no daría un salto.
const DELTA_MAX_S = 0.1;
// Cuánto hay que mover el mouse con el botón apretado para que cuente como
// arrastre (y no como un clic con un temblor de mano).
const UMBRAL_ARRASTRE_PX = 5;

const BOTON_FLECHA =
  "flex h-11 w-11 items-center justify-center rounded-full border text-[16px] transition-colors";

const sinSuscripcion = () => () => {};
const sinOrden = () => null;

/**
 * El orden al azar de las `cantidad` tarjetas, o null mientras se hidrata. Es
 * una fuente externa (`useSyncExternalStore`) y no un estado puesto en un
 * efecto: el snapshot de servidor, `null`, es el orden de relevancia con el
 * que llega el HTML, y el del cliente se baraja UNA vez por montaje.
 */
function useOrdenAleatorio(cantidad: number): number[] | null {
  const guardado = useRef<{ cantidad: number; orden: number[] } | null>(null);
  return useSyncExternalStore(
    sinSuscripcion,
    () => {
      if (guardado.current?.cantidad !== cantidad) {
        guardado.current = { cantidad, orden: barajar(cantidad) };
      }
      return guardado.current.orden;
    },
    sinOrden,
  );
}

/** Lo que mide un conjunto completo de tarjetas: de la primera a su primera copia. */
function anchoDelConjunto(pista: HTMLElement, cantidad: number): number {
  const primera = pista.children[0] as HTMLElement | undefined;
  const copia = pista.children[cantidad] as HTMLElement | undefined;
  return primera && copia ? copia.offsetLeft - primera.offsetLeft : 0;
}

export function CarruselDestacados({ children }: { children: ReactNode }) {
  const tarjetas = Children.toArray(children);
  const cantidad = Children.count(children);

  const orden = useOrdenAleatorio(cantidad);

  const [pausado, setPausado] = useState(false);
  const [enVista, setEnVista] = useState(false);
  const sinMovimiento = useMediaQuery("(prefers-reduced-motion: reduce)");

  const region = useRef<HTMLDivElement>(null);
  const pista = useRef<HTMLUListElement>(null);
  // Hasta cuándo (performance.now) no se mueve: la espera inicial y la pausa
  // posterior a un gesto del usuario.
  const quietoHasta = useRef<number | null>(null);
  const normalizar = useRef<number | undefined>(undefined);
  // Mouse con el botón apretado sobre la pista: no avanza mientras dure.
  const pulsado = useRef(false);
  // El último gesto fue un arrastre: el clic que le sigue no debe abrir el producto.
  const arrastrado = useRef(false);

  // Deja recorrido hacia el lado al que se va a ir. Hacia atrás, cerca del 0 no
  // lo hay: se pasa a la misma posición un conjunto más adelante, que se ve
  // idéntica. Hacia adelante, después del primer conjunto no queda una página
  // de copias: se vuelve a la posición equivalente de antes.
  const acomodar = useCallback(
    (direccion: 1 | -1) => {
      const el = pista.current;
      if (!el) return;
      const conjunto = anchoDelConjunto(el, cantidad);
      if (conjunto === 0) return;
      if (direccion === -1 && el.scrollLeft < el.clientWidth + SEPARACION_PX) {
        el.scrollLeft += conjunto;
      } else if (direccion === 1 && el.scrollLeft > conjunto) {
        el.scrollLeft -= conjunto;
      }
    },
    [cantidad],
  );

  const mover = useCallback(
    (direccion: 1 | -1) => {
      const el = pista.current;
      if (!el) return;
      acomodar(direccion);
      el.scrollBy({
        left: direccion * (el.clientWidth + SEPARACION_PX),
        behavior: sinMovimiento ? "auto" : "smooth",
      });
    },
    [acomodar, sinMovimiento],
  );

  // Al aplicarse el orden al azar las tarjetas cambian de lugar, y el navegador
  // puede seguir a la que estaba a la vista: la pista abría ya corrida. Se
  // devuelve al inicio antes de pintar.
  useLayoutEffect(() => {
    if (orden !== null) pista.current?.scrollTo({ left: 0, behavior: "instant" });
  }, [orden]);

  const usado = useCallback(() => {
    quietoHasta.current = performance.now() + PAUSA_TRAS_USO_MS;
  }, []);

  // Con el dedo o la rueda sobre la pista, se asegura que haya recorrido hacia
  // los dos lados antes de que el gesto empiece: a mitad de un deslizamiento el
  // navegador ya no sigue al dedo desde la posición nueva. Con el dedo el salto
  // no rompe el toque —la copia que queda debajo es el mismo producto—; con el
  // mouse sí rompería el clic (ver `alPulsar`).
  const alTocar = useCallback(() => {
    usado();
    acomodar(-1);
  }, [usado, acomodar]);

  // La rueda solo cuenta si es horizontal: con la vertical se está recorriendo
  // la página, y pasar por encima del carrusel no debe detenerlo.
  const alRodar = useCallback(
    (e: { deltaX: number; deltaY: number }) => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) alTocar();
    },
    [alTocar],
  );

  // Clic o arrastre con el mouse: lo detiene, y arrastrar además desliza la
  // pista (el mouse no desplaza una pista con scroll por sí solo). Los
  // movimientos se siguen en `window`, así el gesto no se corta si el puntero
  // sale de la pista. El dedo no pasa por acá: la pista ya se desliza sola.
  // Al apretar la pista NO salta: el botón bajaría sobre una tarjeta y subiría
  // sobre otra, y el navegador no daría el clic. El recorrido hacia atrás se
  // hace cuando el gesto ya es un arrastre.
  const alPulsar = useCallback(
    (e: EventoPuntero) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      const el = pista.current;
      if (!el) return;
      pulsado.current = true;
      arrastrado.current = false;
      usado();
      const x0 = e.clientX;
      let izquierda0 = el.scrollLeft;

      const mueve = (m: PointerEvent) => {
        const dx = m.clientX - x0;
        if (!arrastrado.current && Math.abs(dx) > UMBRAL_ARRASTRE_PX) {
          arrastrado.current = true;
          acomodar(-1);
          izquierda0 = el.scrollLeft;
        }
        if (arrastrado.current) el.scrollLeft = izquierda0 - dx;
      };
      const suelta = () => {
        pulsado.current = false;
        usado();
        window.removeEventListener("pointermove", mueve);
        window.removeEventListener("pointerup", suelta);
        window.removeEventListener("pointercancel", suelta);
      };
      window.addEventListener("pointermove", mueve);
      window.addEventListener("pointerup", suelta);
      window.addEventListener("pointercancel", suelta);
    },
    [acomodar, usado],
  );

  // Si la pista quedó pasada del primer conjunto después de un gesto (se
  // deslizó hasta las copias), se devuelve a su equivalente, sin que se note.
  const alDesplazar = useCallback(() => {
    window.clearTimeout(normalizar.current);
    normalizar.current = window.setTimeout(() => {
      const el = pista.current;
      if (!el) return;
      const conjunto = anchoDelConjunto(el, cantidad);
      if (conjunto > 0 && el.scrollLeft >= conjunto) el.scrollLeft -= conjunto;
    }, 150);
  }, [cantidad]);
  useEffect(() => () => window.clearTimeout(normalizar.current), []);

  useEffect(() => {
    const el = region.current;
    if (!el) return;
    const observador = new IntersectionObserver(
      ([entrada]) => setEnVista(entrada?.isIntersecting ?? false),
      { threshold: 0.3 },
    );
    observador.observe(el);
    return () => observador.disconnect();
  }, []);

  // El bucle: una posición propia en punto flotante (el navegador redondea
  // `scrollLeft`, y a ~1 px por cuadro el redondeo se comería el avance).
  useEffect(() => {
    if (pausado || sinMovimiento || !enVista || orden === null) return;
    const region_ = region.current;
    const el = pista.current;
    if (!region_ || !el) return;

    // La primera vez que se ve, queda quieto ESPERA_INICIAL_MS.
    quietoHasta.current ??= performance.now() + ESPERA_INICIAL_MS;

    let cuadro = 0;
    let anterior = performance.now();
    let posicion: number | null = null; // null = hay que leerla de la pista
    let escrita = 0;
    let conjunto = 0;
    let porSegundo = 0;

    const paso = (ahora: number) => {
      cuadro = requestAnimationFrame(paso);
      const dt = Math.min((ahora - anterior) / 1000, DELTA_MAX_S);
      anterior = ahora;

      const detenido =
        document.hidden ||
        pulsado.current ||
        ahora < (quietoHasta.current ?? 0) ||
        region_.querySelector(":focus-visible") !== null;
      if (detenido) {
        posicion = null;
        return;
      }

      // Lo medido cambia con el ancho de pantalla: una tarjeta (más su
      // separación) cada MS_POR_TARJETA.
      if (porSegundo === 0 || posicion === null) {
        conjunto = anchoDelConjunto(el, cantidad);
        const tarjeta = el.children[0] as HTMLElement | undefined;
        if (!tarjeta || conjunto === 0) return;
        porSegundo = (tarjeta.offsetWidth + SEPARACION_PX) / (MS_POR_TARJETA / 1000);
      }
      // Si alguien movió la pista (dedo, rueda, flechas, teclado), se sigue desde ahí.
      if (posicion === null || Math.abs(el.scrollLeft - escrita) > TOLERANCIA_PX) {
        posicion = el.scrollLeft;
      }
      posicion += porSegundo * dt;
      if (posicion >= conjunto) posicion -= conjunto;
      escrita = posicion;
      el.scrollLeft = posicion;
    };
    cuadro = requestAnimationFrame(paso);

    return () => {
      cancelAnimationFrame(cuadro);
    };
  }, [pausado, sinMovimiento, enVista, orden, cantidad]);

  const lista = orden ? orden.map((i) => tarjetas[i]!) : tarjetas;
  // Solo en el navegador: el HTML del servidor no lleva tarjetas repetidas.
  const copias = orden ? lista.slice(0, COPIAS) : [];

  // Las copias son lo que se ve al final de cada vuelta, así que se pulsan como
  // cualquier tarjeta (no van `inert`); pero no se recorren con el teclado.
  useEffect(() => {
    for (const enlace of pista.current?.querySelectorAll<HTMLElement>("li[data-copia] a") ?? []) {
      enlace.tabIndex = -1;
    }
  }, [orden]);

  return (
    <>
      {/* Título y controles en una fila a cualquier ancho; la leyenda va debajo
          hasta `lg`, donde cabe entre el título y los botones. */}
      <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-3">
        <h2 className="text-26 sm:text-38 font-semibold tracking-[-0.025em]">Destacados</h2>
        <span className="text-texto-terciario order-last w-full font-mono text-[12px] lg:order-none lg:ml-auto lg:w-auto">
          Precios en quetzales, IVA incluido
        </span>
        <div className="flex flex-none gap-2.5">
          {sinMovimiento ? null : (
            <button
              type="button"
              onClick={() => setPausado((p) => !p)}
              aria-label={
                pausado ? "Reanudar el carrusel de destacados" : "Pausar el carrusel de destacados"
              }
              className={`${BOTON_FLECHA} border-borde-pildora text-texto-terciario`}
            >
              <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden>
                {pausado ? <path d="M2 1 11 6 2 11Z" /> : <path d="M2 1h3v10H2ZM7 1h3v10H7Z" />}
              </svg>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              usado();
              mover(-1);
            }}
            aria-label="Destacados anteriores"
            className={`${BOTON_FLECHA} border-borde-pildora text-texto-terciario hidden sm:flex`}
          >
            ←
          </button>
          <button
            type="button"
            onClick={() => {
              usado();
              mover(1);
            }}
            aria-label="Destacados siguientes"
            className={`${BOTON_FLECHA} border-negro hidden sm:flex`}
          >
            →
          </button>
        </div>
      </div>

      <div
        ref={region}
        role="group"
        aria-roledescription="carrusel"
        aria-label="Productos destacados"
        onTouchStart={alTocar}
        onWheel={alRodar}
        onPointerDown={alPulsar}
        onKeyDown={usado}
      >
        <ul
          ref={pista}
          onScroll={alDesplazar}
          // Sin la imagen «fantasma» del navegador al arrastrar un enlace, y sin
          // seleccionar texto: el arrastre es de la pista.
          onDragStart={(e) => e.preventDefault()}
          onClickCapture={(e) => {
            if (arrastrado.current) {
              e.preventDefault();
              e.stopPropagation();
              arrastrado.current = false;
            }
          }}
          // Foco para quien navega con el teclado: las flechas desplazan la pista.
          tabIndex={0}
          className="flex [scrollbar-width:none] gap-4 overflow-x-auto select-none [&::-webkit-scrollbar]:hidden"
        >
          {lista.map((tarjeta) => (
            <li
              key={(tarjeta as { key: string | null }).key}
              // Mismas columnas que la rejilla (1 / 2 / 4 / 6), y en móvil una
              // tarjeta y media para que se note que hay más a un lado.
              className="flex shrink-0 basis-[72%] sm:basis-[calc((100%-16px)/2)] lg:basis-[calc((100%-48px)/4)] xl:basis-[calc((100%-80px)/6)] [&>*]:w-full"
            >
              {tarjeta}
            </li>
          ))}
          {copias.map((tarjeta) => (
            <li
              key={`copia-${(tarjeta as { key: string | null }).key}`}
              aria-hidden
              data-copia
              className="flex shrink-0 basis-[72%] sm:basis-[calc((100%-16px)/2)] lg:basis-[calc((100%-48px)/4)] xl:basis-[calc((100%-80px)/6)] [&>*]:w-full"
            >
              {tarjeta}
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}
