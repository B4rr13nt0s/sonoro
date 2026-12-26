"use client";

import { Component, Suspense, type ReactNode } from "react";

import type { ModelId } from "@/lib/models3d.ts";

import { ProductModel3D, olvidarModelo } from "./ProductModel3D";

/** Pausas antes de volver a pedir un modelo que no bajó. */
const ESPERAS_MS = [1000, 3000];

interface Props {
  id: ModelId;
  anguloRef?: React.RefObject<number>;
  /** El que está en cuadro: si no baja ni reintentando, cae el canvas entero. */
  enCuadro?: boolean;
}

/**
 * Un modelo del carrusel. drei guarda en caché también la descarga que FALLÓ:
 * un corte de red durante la precarga tiraba el canvas entero cuando ese
 * producto se acercaba, y no se arreglaba hasta recargar la página. Acá el
 * error queda en su slide, se olvida y se vuelve a pedir. Agotados los
 * intentos, un vecino se queda vacío (se pide otra vez al llegar a él) y el que
 * está en cuadro lanza el error a SinCanvasSiFalla, que pone la imagen estática.
 *
 * Va con `key={id}` para que cada producto empiece sus intentos de cero.
 */
export class ModeloConReintento extends Component<Props, { error: unknown }> {
  state: { error: unknown } = { error: null };
  #fallos = 0;
  #reloj: ReturnType<typeof setTimeout> | undefined;

  static getDerivedStateFromError(error: unknown) {
    return { error: error ?? new Error("modelo sin cargar") };
  }

  componentDidCatch(): void {
    olvidarModelo(this.props.id);
    const espera = ESPERAS_MS[this.#fallos];
    this.#fallos += 1;
    if (espera === undefined) {
      if (this.props.enCuadro) this.forceUpdate();
      return;
    }
    this.#reloj = setTimeout(() => this.setState({ error: null }), espera);
  }

  componentWillUnmount(): void {
    clearTimeout(this.#reloj);
  }

  render(): ReactNode {
    const { id, anguloRef, enCuadro } = this.props;
    if (this.state.error !== null) {
      if (enCuadro && this.#fallos > ESPERAS_MS.length) throw this.state.error;
      return null;
    }
    return (
      <Suspense fallback={null}>
        <ProductModel3D id={id} anguloRef={anguloRef} />
      </Suspense>
    );
  }
}
