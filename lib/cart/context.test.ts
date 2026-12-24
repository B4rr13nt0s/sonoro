// Cubre la carrera de hidratación que la marca de hidratación de
// lib/cart/context.ts (AlmacenCarrito) existe para evitar: sin ella, el primer
// guardado correría con el carrito vacío inicial ANTES de leer localStorage,
// pisando un carrito real de una sesión anterior. Una aserción que solo mire
// el estado final de localStorage no detectaría esa regresión (React
// termina corrigiéndolo en el commit siguiente dentro de act()) — por eso
// este test espía cada escritura y verifica que NINGUNA, ni siquiera una
// transitoria, haya guardado un carrito vacío.
import test from "node:test";
import assert from "node:assert/strict";
import { createElement, useEffect, useLayoutEffect } from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { JSDOM } from "jsdom";

import { CartProvider, useCart } from "./context.ts";
import { CART_STORAGE_KEY, loadCart } from "./storage.ts";
import { SCHEMA_VERSION, type CatalogoSku } from "./types.ts";

test("CartProvider: montar con un carrito ya guardado no lo pisa con el estado vacío inicial", async () => {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
    url: "http://localhost/",
  });
  const globalAny = globalThis as Record<string, unknown>;
  // `navigator` es un getter propio de Node (no un valor asignable) —
  // Object.defineProperty lo reemplaza igual, y guardamos el descriptor
  // original (no solo el valor) para poder restaurarlo tal cual al salir.
  const descriptorNavigatorOriginal = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const anteriores = {
    window: globalAny.window,
    document: globalAny.document,
    IS_REACT_ACT_ENVIRONMENT: globalAny.IS_REACT_ACT_ENVIRONMENT,
  };
  globalAny.window = dom.window;
  globalAny.document = dom.window.document;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  globalAny.IS_REACT_ACT_ENVIRONMENT = true;

  // `Storage` (jsdom, igual que el spec real) es un "legacy platform
  // object": sus instancias interceptan cualquier asignación de propiedad
  // como una escritura de storage-key, así que `localStorage.setItem = fn`
  // NO reemplaza el método — hay que parchear el método en el PROTOTIPO, y
  // declararlo fuera del try para poder restaurarlo en el finally pase lo
  // que pase.
  const storageProto = Object.getPrototypeOf(dom.window.localStorage) as {
    setItem: (key: string, value: string) => void;
  };
  const setItemOriginal = storageProto.setItem;

  try {
    const carritoGuardado = {
      schemaVersion: SCHEMA_VERSION,
      items: [
        {
          sku: "SQ12-D2",
          qty: 1,
          unitPriceCents: 245000,
          currency: "GTQ",
          nombreSnapshot: 'Serie SQ 12" D2',
          imagenSnapshot: null,
          addedAt: "2026-08-20T10:00:00.000Z",
        },
      ],
      createdAt: "2026-08-20T10:00:00.000Z",
      updatedAt: "2026-08-20T10:00:00.000Z",
    };
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(carritoGuardado));

    // catalogo coincide exactamente con el ítem guardado — reconcile() no
    // debería tocarlo, así este test aísla el race de hidratación de la
    // lógica de reconciliación (que ya tiene su propia cobertura en
    // reconcile.test.ts).
    const catalogo: CatalogoSku[] = [
      { sku: "SQ12-D2", activo: true, disponibilidad: "disponible", precioCents: 245000 },
    ];

    const escrituras: string[] = [];
    storageProto.setItem = function (this: Storage, key: string, value: string) {
      if (key === CART_STORAGE_KEY) escrituras.push(value);
      return setItemOriginal.call(this, key, value);
    };

    // Objeto contenedor en vez de reasignar un `let` externo: TypeScript no
    // sigue de forma confiable la narrowing de una reasignación hecha
    // dentro de una función anidada (Probe) sobre una variable del scope
    // exterior.
    const probeState: { valor: ReturnType<typeof useCart> | null } = { valor: null };
    function Probe() {
      probeState.valor = useCart();
      return null;
    }

    const contenedor = document.getElementById("root");
    if (!contenedor) throw new Error("no se encontró #root en el DOM de prueba");
    const root = createRoot(contenedor);

    await act(async () => {
      // `children` va en las props (no como 3er argumento de createElement)
      // porque el tipo de CartProvider lo declara requerido — el overload
      // de createElement para componentes con props tipadas exige
      // `children` ahí mismo aunque también se pueda pasar como rest arg.
      // eslint-disable-next-line react/no-children-prop
      root.render(createElement(CartProvider, { catalogo, children: createElement(Probe) }));
    });

    for (const escritura of escrituras) {
      const parseado = JSON.parse(escritura);
      assert.notEqual(
        parseado.items.length,
        0,
        `se guardó un carrito vacío durante el montaje: ${escritura}`,
      );
    }

    // Y ninguna escritura en absoluto: lo leído ya estaba guardado tal cual,
    // y reescribirlo despertaba a todas las demás pestañas en cada carga.
    assert.equal(escrituras.length, 0, "un carrito que no cambió no se reescribe");
    assert.equal(probeState.valor?.items.length, 1);
    assert.equal(probeState.valor?.items[0].sku, "SQ12-D2");

    const final = window.localStorage.getItem(CART_STORAGE_KEY);
    assert.ok(final);
    assert.equal(JSON.parse(final).items.length, 1);

    await act(async () => {
      root.unmount();
    });
  } finally {
    storageProto.setItem = setItemOriginal;
    globalAny.window = anteriores.window;
    globalAny.document = anteriores.document;
    if (descriptorNavigatorOriginal) {
      Object.defineProperty(globalThis, "navigator", descriptorNavigatorOriginal);
    }
    globalAny.IS_REACT_ACT_ENVIRONMENT = anteriores.IS_REACT_ACT_ENVIRONMENT;
  }
});

// Dos pestañas: la otra guardó un carrito distinto y el navegador avisa con
// `storage`. Antes nadie escuchaba ese evento, y la pestaña de acá pisaba lo
// de la otra en su siguiente escritura.
test("CartProvider: adopta lo que otra pestaña guardó, sin reescribirlo, y lo conserva al cambiar algo", async () => {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
    url: "http://localhost/",
  });
  const globalAny = globalThis as Record<string, unknown>;
  const descriptorNavigatorOriginal = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const anteriores = {
    window: globalAny.window,
    document: globalAny.document,
    IS_REACT_ACT_ENVIRONMENT: globalAny.IS_REACT_ACT_ENVIRONMENT,
  };
  globalAny.window = dom.window;
  globalAny.document = dom.window.document;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  globalAny.IS_REACT_ACT_ENVIRONMENT = true;

  const storageProto = Object.getPrototypeOf(dom.window.localStorage) as {
    setItem: (key: string, value: string) => void;
  };
  const setItemOriginal = storageProto.setItem;

  try {
    const linea = (sku: string, unitPriceCents: number) => ({
      sku,
      qty: 1,
      unitPriceCents,
      currency: "GTQ" as const,
      nombreSnapshot: sku,
      imagenSnapshot: null,
      addedAt: "2026-09-25T10:00:00.000Z",
    });
    const catalogo: CatalogoSku[] = [
      { sku: "SQ12-D2", activo: true, disponibilidad: "disponible", precioCents: 245000 },
      { sku: "PRX60C", activo: true, disponibilidad: "disponible", precioCents: 118000 },
      { sku: "KSL-8B", activo: true, disponibilidad: "disponible", precioCents: 190000 },
    ];

    const escrituras: string[] = [];
    storageProto.setItem = function (this: Storage, key: string, value: string) {
      if (key === CART_STORAGE_KEY) escrituras.push(value);
      return setItemOriginal.call(this, key, value);
    };

    const probeState: { valor: ReturnType<typeof useCart> | null } = { valor: null };
    function Probe() {
      probeState.valor = useCart();
      return null;
    }

    const contenedor = document.getElementById("root");
    if (!contenedor) throw new Error("no se encontró #root en el DOM de prueba");
    const root = createRoot(contenedor);
    await act(async () => {
      // eslint-disable-next-line react/no-children-prop
      root.render(createElement(CartProvider, { catalogo, children: createElement(Probe) }));
    });
    assert.equal(probeState.valor?.items.length, 0);

    // La otra pestaña guarda dos líneas. Una con un precio viejo: reconcile()
    // la corrige acá, y aun así esta pestaña no debe reescribir.
    const deLaOtraPestaña = {
      schemaVersion: SCHEMA_VERSION,
      items: [linea("SQ12-D2", 245000), linea("PRX60C", 100000)],
      createdAt: "2026-09-25T10:00:00.000Z",
      updatedAt: "2026-09-25T10:00:00.000Z",
    };
    setItemOriginal.call(
      dom.window.localStorage,
      CART_STORAGE_KEY,
      JSON.stringify(deLaOtraPestaña),
    );
    const antesDelEvento = escrituras.length;
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.StorageEvent("storage", { key: CART_STORAGE_KEY }));
    });

    assert.deepEqual(
      probeState.valor?.items.map((i) => i.sku),
      ["SQ12-D2", "PRX60C"],
    );
    assert.equal(probeState.valor?.items[1].unitPriceCents, 118000, "precio corregido");
    assert.equal(
      probeState.valor?.createdAt,
      "2026-09-25T10:00:00.000Z",
      "mismo carrito, mismo Ref",
    );
    assert.equal(escrituras.length, antesDelEvento, "no reescribe lo que llegó de otra pestaña");

    // El aviso de lo corregido sale UNA vez: /carrito lo muestra y llama a
    // descartarCambios(). Sin escribir (es lo que evita el bucle entre
    // pestañas), pero la diferencia tiene que desaparecer: si no, el aviso
    // volvía en cada visita a /carrito hasta el primer cambio propio.
    assert.ok((probeState.valor?.cambios.length ?? 0) > 0, "hay un precio corregido que avisar");
    await act(async () => {
      probeState.valor?.descartarCambios();
    });
    assert.equal(probeState.valor?.cambios.length, 0, "el aviso no reaparece");
    assert.equal(escrituras.length, antesDelEvento, "descartar tampoco reescribe");
    assert.equal(probeState.valor?.items[1].unitPriceCents, 118000);

    // Un cambio propio guarda el carrito ENTERO, con lo de la otra pestaña.
    await act(async () => {
      probeState.valor?.addItem({
        sku: "KSL-8B",
        qty: 1,
        unitPriceCents: 190000,
        currency: "GTQ",
        nombreSnapshot: "KSL-8B",
        imagenSnapshot: null,
      });
    });
    const final = JSON.parse(window.localStorage.getItem(CART_STORAGE_KEY) ?? "null");
    assert.deepEqual(
      final.items.map((i: { sku: string }) => i.sku),
      ["SQ12-D2", "PRX60C", "KSL-8B"],
    );

    // Otra clave de localStorage no toca el carrito.
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.StorageEvent("storage", { key: "otra-cosa" }));
    });
    assert.equal(probeState.valor?.items.length, 3);

    await act(async () => {
      root.unmount();
    });
  } finally {
    storageProto.setItem = setItemOriginal;
    globalAny.window = anteriores.window;
    globalAny.document = anteriores.document;
    if (descriptorNavigatorOriginal) {
      Object.defineProperty(globalThis, "navigator", descriptorNavigatorOriginal);
    }
    globalAny.IS_REACT_ACT_ENVIRONMENT = anteriores.IS_REACT_ACT_ENVIRONMENT;
  }
});

// Guardado vs. mostrado (lib/cart/context.ts): lo guardado es el carrito tal
// como lo armó el cliente; lo mostrado y los avisos se DERIVAN contra el
// catálogo, y solo descartarCambios() guarda el carrito corregido.
test("CartProvider: deriva el carrito corregido y los avisos sin reescribir lo guardado", async () => {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
    url: "http://localhost/",
  });
  const globalAny = globalThis as Record<string, unknown>;
  const descriptorNavigatorOriginal = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const anteriores = {
    window: globalAny.window,
    document: globalAny.document,
    IS_REACT_ACT_ENVIRONMENT: globalAny.IS_REACT_ACT_ENVIRONMENT,
  };
  globalAny.window = dom.window;
  globalAny.document = dom.window.document;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  globalAny.IS_REACT_ACT_ENVIRONMENT = true;

  try {
    const CREADO = "2026-09-20T10:00:00.000Z";
    const linea = (sku: string, unitPriceCents: number, qty = 1) => ({
      sku,
      qty,
      unitPriceCents,
      currency: "GTQ" as const,
      nombreSnapshot: sku,
      imagenSnapshot: null,
      addedAt: CREADO,
    });
    const carrito = (items: ReturnType<typeof linea>[], createdAt = CREADO) => ({
      schemaVersion: SCHEMA_VERSION,
      items,
      createdAt,
      updatedAt: createdAt,
    });
    // Un precio viejo y un producto que se agotó después de agregarlo.
    window.localStorage.setItem(
      CART_STORAGE_KEY,
      JSON.stringify(carrito([linea("SQ12-D2", 200000), linea("P1T-S", 145000)])),
    );
    const catalogo: CatalogoSku[] = [
      { sku: "SQ12-D2", activo: true, disponibilidad: "disponible", precioCents: 245000 },
      { sku: "P1T-S", activo: true, disponibilidad: "agotado", precioCents: 145000 },
    ];
    const precio = {
      tipo: "precio_actualizado" as const,
      sku: "SQ12-D2",
      nombreSnapshot: "SQ12-D2",
      precioAnteriorCents: 200000,
      precioActualCents: 245000,
    };
    const agotado = { tipo: "eliminado_agotado" as const, sku: "P1T-S", nombreSnapshot: "P1T-S" };

    const probeState: { valor: ReturnType<typeof useCart> | null } = { valor: null };
    function Probe() {
      probeState.valor = useCart();
      return null;
    }
    const contenedor = document.getElementById("root");
    if (!contenedor) throw new Error("no se encontró #root en el DOM de prueba");
    const root = createRoot(contenedor);
    await act(async () => {
      // eslint-disable-next-line react/no-children-prop
      root.render(createElement(CartProvider, { catalogo, children: createElement(Probe) }));
    });

    // Lo mostrado ya está corregido, y los avisos son la diferencia...
    assert.deepEqual(
      probeState.valor?.items.map((i) => [i.sku, i.unitPriceCents]),
      [["SQ12-D2", 245000]],
    );
    assert.deepEqual(probeState.valor?.cambios, [precio, agotado]);
    // ...pero lo guardado sigue como lo armó el cliente: la evidencia queda.
    assert.deepEqual(
      loadCart().items.map((i) => [i.sku, i.unitPriceCents]),
      [
        ["SQ12-D2", 200000],
        ["P1T-S", 145000],
      ],
    );

    // Sumar desde la ficha a la línea con el precio viejo no borra el aviso:
    // lo guardado conserva el precio con el que el cliente la armó.
    await act(async () => {
      probeState.valor?.addItem({
        sku: "SQ12-D2",
        qty: 1,
        unitPriceCents: 245000,
        currency: "GTQ",
        nombreSnapshot: "SQ12-D2",
        imagenSnapshot: null,
      });
    });
    assert.deepEqual(probeState.valor?.cambios, [precio, agotado]);
    assert.deepEqual(
      loadCart().items.map((i) => [i.sku, i.unitPriceCents, i.qty]),
      [
        ["SQ12-D2", 200000, 2],
        ["P1T-S", 145000, 1],
      ],
    );

    // /carrito los mostró: se guarda el corregido y no queda nada que avisar.
    await act(async () => {
      probeState.valor?.descartarCambios();
    });
    assert.deepEqual(probeState.valor?.cambios, []);
    assert.deepEqual(
      loadCart().items.map((i) => [i.sku, i.unitPriceCents]),
      [["SQ12-D2", 245000]],
    );

    // Lo que reconcile() quitaría no entra, y addItem() dice cuánto entró.
    const nuevo = (sku: string, qty = 1) => ({
      sku,
      qty,
      unitPriceCents: 245000,
      currency: "GTQ" as const,
      nombreSnapshot: sku,
      imagenSnapshot: null,
    });
    const entradas: (number | undefined)[] = [];
    for (const item of [nuevo("P1T-S"), nuevo("NO-EXISTE"), nuevo("SQ12-D2", 96)]) {
      await act(async () => {
        entradas.push(probeState.valor?.addItem(item));
      });
    }
    // Dos agregados en el MISMO render (doble clic): el segundo ya ve lo que
    // agregó el primero, aunque React todavía no haya re-renderizado.
    await act(async () => {
      const { addItem } = probeState.valor ?? {};
      entradas.push(addItem?.(nuevo("SQ12-D2", 5)));
      entradas.push(addItem?.(nuevo("SQ12-D2", 5)));
    });
    assert.deepEqual(entradas, [0, 0, 96, 1, 0]);
    assert.equal(probeState.valor?.items[0].qty, 99);

    // Otra pestaña (con un catálogo viejo) guardó el carrito con el agotado:
    // esta lo adopta, lo muestra corregido y lo avisa, sin reescribirlo.
    const deLaOtra = JSON.stringify(carrito([linea("SQ12-D2", 245000), linea("P1T-S", 145000)]));
    window.localStorage.setItem(CART_STORAGE_KEY, deLaOtra);
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.StorageEvent("storage", { key: CART_STORAGE_KEY }));
    });
    assert.deepEqual(
      probeState.valor?.items.map((i) => i.sku),
      ["SQ12-D2"],
    );
    assert.deepEqual(probeState.valor?.cambios, [agotado]);
    assert.equal(window.localStorage.getItem(CART_STORAGE_KEY), deLaOtra, "no lo reescribe");

    // La otra pestaña pide: el carrito se vacía con otro createdAt, y el
    // aviso se va con el carrito que corregía.
    window.localStorage.setItem(
      CART_STORAGE_KEY,
      JSON.stringify(carrito([], "2026-09-28T12:00:00.000Z")),
    );
    await act(async () => {
      dom.window.dispatchEvent(new dom.window.StorageEvent("storage", { key: CART_STORAGE_KEY }));
    });
    assert.deepEqual(probeState.valor?.cambios, []);
    assert.equal(probeState.valor?.createdAt, "2026-09-28T12:00:00.000Z");

    await act(async () => {
      root.unmount();
    });
  } finally {
    globalAny.window = anteriores.window;
    globalAny.document = anteriores.document;
    if (descriptorNavigatorOriginal) {
      Object.defineProperty(globalThis, "navigator", descriptorNavigatorOriginal);
    }
    globalAny.IS_REACT_ACT_ENVIRONMENT = anteriores.IS_REACT_ACT_ENVIRONMENT;
  }
});

// El almacén del carrito (AlmacenCarrito en lib/cart/context.ts): lo que se
// hace antes de hidratar no se pierde, el carrito leído y la marca de
// hidratación llegan en el mismo render, cada cambio se guarda en el mismo
// llamado, y lo que hubo que normalizar al leer sí se reescribe.
test("CartProvider: lo previo a hidratar se conserva, un solo render hidratado y guardado en el acto", async () => {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
    url: "http://localhost/",
  });
  const globalAny = globalThis as Record<string, unknown>;
  const descriptorNavigatorOriginal = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const anteriores = {
    window: globalAny.window,
    document: globalAny.document,
    IS_REACT_ACT_ENVIRONMENT: globalAny.IS_REACT_ACT_ENVIRONMENT,
  };
  globalAny.window = dom.window;
  globalAny.document = dom.window.document;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  globalAny.IS_REACT_ACT_ENVIRONMENT = true;

  try {
    const CREADO = "2026-09-20T10:00:00.000Z";
    const linea = (sku: string, unitPriceCents: number, qty: number) => ({
      sku,
      qty,
      unitPriceCents,
      currency: "GTQ" as const,
      nombreSnapshot: sku,
      imagenSnapshot: null,
      addedAt: CREADO,
    });
    // Guardado antes del tope de 99: leerCarrito() lo normaliza, así que
    // esta vez sí hay que reescribirlo.
    window.localStorage.setItem(
      CART_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        items: [linea("SQ12-D2", 200000, 150)],
        createdAt: CREADO,
        updatedAt: CREADO,
      }),
    );
    const catalogo: CatalogoSku[] = [
      { sku: "SQ12-D2", activo: true, disponibilidad: "disponible", precioCents: 245000 },
      { sku: "PRX60C", activo: true, disponibilidad: "disponible", precioCents: 118000 },
      { sku: "KSL-8B", activo: true, disponibilidad: "disponible", precioCents: 190000 },
    ];
    const nuevo = (sku: string, unitPriceCents: number) => ({
      sku,
      qty: 1,
      unitPriceCents,
      currency: "GTQ" as const,
      nombreSnapshot: sku,
      imagenSnapshot: null,
    });

    // Cada render que ve un consumidor: hidratado o no, y qué muestra.
    const renders: { hydrated: boolean; skus: string[] }[] = [];
    const probeState: { valor: ReturnType<typeof useCart> | null } = { valor: null };
    const previo: { agregadas: number | null } = { agregadas: null };
    function Probe() {
      const carrito = useCart();
      probeState.valor = carrito;
      renders.push({ hydrated: carrito.hydrated, skus: carrito.items.map((i) => i.sku) });
      // Un efecto de LAYOUT corre antes que los efectos pasivos del
      // provider, o sea antes de leer localStorage: es el clic que React
      // reproduce durante la hidratación de la página.
      useLayoutEffect(() => {
        previo.agregadas = carrito.addItem(nuevo("PRX60C", 118000));
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, []);
      return null;
    }
    const contenedor = document.getElementById("root");
    if (!contenedor) throw new Error("no se encontró #root en el DOM de prueba");
    const root = createRoot(contenedor);
    await act(async () => {
      // eslint-disable-next-line react/no-children-prop
      root.render(createElement(CartProvider, { catalogo, children: createElement(Probe) }));
    });

    // Lo agregado antes de hidratar sigue ahí, encima del carrito leído, y
    // quedó guardado junto con el tope aplicado.
    assert.equal(previo.agregadas, 1);
    assert.deepEqual(
      probeState.valor?.items.map((i) => [i.sku, i.qty]),
      [
        ["SQ12-D2", 99],
        ["PRX60C", 1],
      ],
    );
    assert.deepEqual(
      loadCart().items.map((i) => [i.sku, i.qty]),
      [
        ["SQ12-D2", 99],
        ["PRX60C", 1],
      ],
    );

    // Ningún render mostró el carrito leído sin la marca de hidratación: si
    // llegaran por separado, habría un frame con el carrito sin corregir.
    assert.deepEqual(
      renders.filter((r) => !r.hydrated && r.skus.includes("SQ12-D2")),
      [],
      "el carrito leído llega junto con hydrated = true",
    );

    // Cada cambio propio queda en localStorage EN EL MISMO LLAMADO, antes de
    // que React vuelva a renderizar: no hay hueco donde un evento `storage`
    // de otra pestaña se lleve lo agregado.
    await act(async () => {
      probeState.valor?.addItem(nuevo("KSL-8B", 190000));
      assert.deepEqual(
        loadCart().items.map((i) => i.sku),
        ["SQ12-D2", "PRX60C", "KSL-8B"],
        "guardado antes del re-render",
      );
    });

    await act(async () => {
      root.unmount();
    });
  } finally {
    globalAny.window = anteriores.window;
    globalAny.document = anteriores.document;
    if (descriptorNavigatorOriginal) {
      Object.defineProperty(globalThis, "navigator", descriptorNavigatorOriginal);
    }
    globalAny.IS_REACT_ACT_ENVIRONMENT = anteriores.IS_REACT_ACT_ENVIRONMENT;
  }
});

// Dos pestañas de /carrito a la vista con catálogos distintos (una abierta antes
// de un deploy que cambió un precio): cada una corrige y guarda lo suyo, la otra
// lo adopta por `storage` y lo corrige de vuelta. Sin la marca «lo guardado es
// de otra pestaña», eso escribía sin parar (190 escrituras en 40 ciclos).
test("CartProvider: dos pestañas con catálogos distintos no se corrigen una a la otra en bucle", async () => {
  const dom = new JSDOM(
    "<!doctype html><html><body><div id='a'></div><div id='b'></div></body></html>",
    { url: "http://localhost/" },
  );
  const globalAny = globalThis as Record<string, unknown>;
  const descriptorNavigatorOriginal = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const anteriores = {
    window: globalAny.window,
    document: globalAny.document,
    IS_REACT_ACT_ENVIRONMENT: globalAny.IS_REACT_ACT_ENVIRONMENT,
  };
  globalAny.window = dom.window;
  globalAny.document = dom.window.document;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  globalAny.IS_REACT_ACT_ENVIRONMENT = true;

  const storageProto = Object.getPrototypeOf(dom.window.localStorage) as {
    setItem: (key: string, value: string) => void;
  };
  const setItemOriginal = storageProto.setItem;
  const escrituras: string[] = [];
  const hora = "2026-10-01T10:00:00.000Z";

  try {
    // `storage` solo se dispara en las OTRAS pestañas: acá, en ambas.
    storageProto.setItem = function (this: Storage, key: string, value: string) {
      if (key === CART_STORAGE_KEY) {
        escrituras.push(value);
        setTimeout(
          () => dom.window.dispatchEvent(new dom.window.StorageEvent("storage", { key })),
          0,
        );
      }
      return setItemOriginal.call(this, key, value);
    };
    setItemOriginal.call(
      dom.window.localStorage,
      CART_STORAGE_KEY,
      JSON.stringify({
        schemaVersion: SCHEMA_VERSION,
        items: [
          {
            sku: "X-1",
            qty: 1,
            unitPriceCents: 100000,
            currency: "GTQ",
            nombreSnapshot: "X",
            imagenSnapshot: null,
            addedAt: hora,
          },
        ],
        createdAt: hora,
        updatedAt: hora,
      }),
    );
    const conPrecio = (precioCents: number): CatalogoSku[] => [
      { sku: "X-1", activo: true, disponibilidad: "disponible", precioCents },
    ];

    // Lo que hace /carrito con la pestaña a la vista: guardar lo corregido.
    function Vista() {
      const { hydrated, cambios, descartarCambios } = useCart();
      useEffect(() => {
        if (hydrated && cambios.length > 0) descartarCambios();
      }, [hydrated, cambios, descartarCambios]);
      return null;
    }

    const a = document.getElementById("a");
    const b = document.getElementById("b");
    if (!a || !b) throw new Error("faltan los contenedores del DOM de prueba");
    const rootA = createRoot(a);
    const rootB = createRoot(b);
    await act(async () => {
      /* eslint-disable react/no-children-prop */
      rootA.render(
        createElement(CartProvider, {
          catalogo: conPrecio(150000),
          children: createElement(Vista),
        }),
      );
      rootB.render(
        createElement(CartProvider, {
          catalogo: conPrecio(100000),
          children: createElement(Vista),
        }),
      );
      /* eslint-enable react/no-children-prop */
    });
    // Tiempo de sobra para que un bucle diera decenas de vueltas.
    for (let i = 0; i < 40; i++) {
      await act(async () => {
        await new Promise((r) => setTimeout(r, 0));
      });
    }

    assert.ok(escrituras.length <= 2, `escrituras: ${escrituras.length} (un bucle da decenas)`);

    await act(async () => {
      rootA.unmount();
      rootB.unmount();
    });
  } finally {
    storageProto.setItem = setItemOriginal;
    globalAny.window = anteriores.window;
    globalAny.document = anteriores.document;
    if (descriptorNavigatorOriginal) {
      Object.defineProperty(globalThis, "navigator", descriptorNavigatorOriginal);
    }
    globalAny.IS_REACT_ACT_ENVIRONMENT = anteriores.IS_REACT_ACT_ENVIRONMENT;
  }
});

// Una pestaña abierta antes de una publicación no conoce los productos nuevos:
// si otra pestaña agrega uno, se vuelve a bajar el catálogo antes de darlo por
// retirado.
test("CartProvider: lo que agrega otra pestaña y este catálogo no conoce no se pierde", async () => {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", {
    url: "http://localhost/",
  });
  const globalAny = globalThis as Record<string, unknown>;
  const descriptorNavigatorOriginal = Object.getOwnPropertyDescriptor(globalThis, "navigator");
  const anteriores = {
    window: globalAny.window,
    document: globalAny.document,
    IS_REACT_ACT_ENVIRONMENT: globalAny.IS_REACT_ACT_ENVIRONMENT,
  };
  globalAny.window = dom.window;
  globalAny.document = dom.window.document;
  Object.defineProperty(globalThis, "navigator", {
    value: dom.window.navigator,
    configurable: true,
    writable: true,
  });
  globalAny.IS_REACT_ACT_ENVIRONMENT = true;
  try {
    const linea = (sku: string) => ({
      sku,
      qty: 1,
      unitPriceCents: 100000,
      currency: "GTQ" as const,
      nombreSnapshot: sku,
      imagenSnapshot: null,
      addedAt: "2026-09-25T10:00:00.000Z",
    });
    const entrada = (sku: string): CatalogoSku => ({
      sku,
      activo: true,
      disponibilidad: "disponible",
      precioCents: 100000,
    });
    const viejo = [entrada("VIEJO")];
    let descargas = 0;
    const cargarCatalogo = async () => {
      descargas++;
      return [entrada("VIEJO"), entrada("NUEVO")];
    };

    const probeState: { valor: ReturnType<typeof useCart> | null } = { valor: null };
    function Probe() {
      probeState.valor = useCart();
      return null;
    }
    const contenedor = document.getElementById("root");
    if (!contenedor) throw new Error("no se encontró #root en el DOM de prueba");
    const root = createRoot(contenedor);
    await act(async () => {
      root.render(
        // eslint-disable-next-line react/no-children-prop
        createElement(CartProvider, {
          catalogo: viejo,
          cargarCatalogo,
          children: createElement(Probe),
        }),
      );
    });

    const desdeOtra = async (skus: string[]) => {
      dom.window.localStorage.setItem(
        CART_STORAGE_KEY,
        JSON.stringify({
          schemaVersion: SCHEMA_VERSION,
          items: skus.map(linea),
          createdAt: "2026-09-25T10:00:00.000Z",
          updatedAt: "2026-09-25T10:00:00.000Z",
        }),
      );
      await act(async () => {
        dom.window.dispatchEvent(new dom.window.StorageEvent("storage", { key: CART_STORAGE_KEY }));
      });
      await act(async () => {});
    };

    await desdeOtra(["VIEJO", "NUEVO"]);
    assert.equal(descargas, 1);
    assert.deepEqual(
      probeState.valor?.items.map((i) => i.sku),
      ["VIEJO", "NUEVO"],
    );
    assert.equal(probeState.valor?.cambios.length, 0);

    // Uno que de verdad no existe: se baja otra vez, y ahí sí se quita.
    await desdeOtra(["VIEJO", "NUEVO", "FANTASMA"]);
    assert.equal(descargas, 2);
    assert.deepEqual(
      probeState.valor?.items.map((i) => i.sku),
      ["VIEJO", "NUEVO"],
    );

    await act(async () => {
      root.unmount();
    });
  } finally {
    globalAny.window = anteriores.window;
    globalAny.document = anteriores.document;
    if (descriptorNavigatorOriginal) {
      Object.defineProperty(globalThis, "navigator", descriptorNavigatorOriginal);
    }
    globalAny.IS_REACT_ACT_ENVIRONMENT = anteriores.IS_REACT_ACT_ENVIRONMENT;
  }
});
