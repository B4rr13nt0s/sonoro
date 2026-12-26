// El decoder de Draco se baja una vez para los nueve modelos. Si esa descarga
// fallaba, DRACOLoader se quedaba con la promesa rechazada para siempre y nunca
// avisaba: los .glb ya bajados no terminaban de abrirse y el cuadro quedaba
// vacío hasta recargar la página. Acá el modelo espera al decoder antes de
// abrirse: si no baja, el error llega a quien pidió el modelo
// (ModeloConReintento) y el intento siguiente lo vuelve a pedir.
import type { useGLTF } from "@react-three/drei";

/** El GLTFLoader de drei. */
type Cargador = Parameters<NonNullable<Parameters<typeof useGLTF.preload>[3]>>[0];

interface Draco {
  preload(): unknown;
  decoderPending: Promise<unknown> | null;
}

async function decoderListo(draco: Draco): Promise<void> {
  draco.preload();
  const pedido = draco.decoderPending;
  try {
    await pedido;
  } catch (error) {
    // Solo si nadie lo pidió otra vez mientras tanto.
    if (draco.decoderPending === pedido) draco.decoderPending = null;
    throw error;
  }
}

// fiber usa un solo GLTFLoader para todos los modelos y pasa por acá en cada
// uno: envolverlo dos veces anidaría las esperas.
const preparados = new WeakSet<object>();

/** Cuarto argumento de `useGLTF` y `useGLTF.preload`. */
export function esperarDecoder(cargador: Cargador): void {
  if (preparados.has(cargador)) return;
  preparados.add(cargador);
  const parse = cargador.parse.bind(cargador);
  cargador.parse = (datos, ruta, alCargar, alFallar) => {
    decoderListo(cargador.dracoLoader as unknown as Draco).then(
      () => parse(datos, ruta, alCargar, alFallar),
      (error: unknown) => alFallar?.(error as ErrorEvent),
    );
  };
}
