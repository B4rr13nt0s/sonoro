import test from "node:test";
import assert from "node:assert/strict";

import { esperarDecoder } from "./decoder.ts";

test("si el decoder no baja, el modelo falla y el intento siguiente lo pide otra vez", async () => {
  let pedidos = 0;
  let hayRed = false;
  const draco = {
    decoderPending: null as Promise<unknown> | null,
    preload() {
      this.decoderPending ??=
        ((pedidos += 1), hayRed ? Promise.resolve() : Promise.reject(new Error("sin red")));
    },
  };
  let abiertos = 0;
  const cargador = {
    dracoLoader: draco,
    parse: (_d: unknown, _r: string, alCargar: (g: unknown) => void) => {
      abiertos += 1;
      alCargar({});
    },
  };
  const preparar = () =>
    esperarDecoder(cargador as unknown as Parameters<typeof esperarDecoder>[0]);
  const abrir = () =>
    new Promise((listo, falla) =>
      (cargador.parse as (...a: unknown[]) => void)(null, "", listo, falla),
    );

  // fiber lo llama con el mismo cargador en cada modelo: se envuelve una vez.
  preparar();
  preparar();
  await assert.rejects(abrir(), /sin red/);
  assert.equal(abiertos, 0);
  hayRed = true;
  await abrir();
  await abrir();
  assert.equal(abiertos, 2);
  assert.equal(pedidos, 2, "uno que falló y uno que sirve para todos");
});
