import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { staticAdapter } from "./static.ts";
import { CATEGORIAS_SITIO } from "../categorias.ts";
import type { Producto } from "../types.ts";

// Conteos derivados de data/catalog.json real, no números fijos — el
// catálogo crece hacia el catálogo real (CLAUDE.md § Fuente de verdad) y
// un total hardcodeado se desincroniza cada vez que se importa una fila
// nueva. Estas pruebas deben seguir pasando sin tocarlas cuando eso pase.
const RUTA_CATALOGO_REAL = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../data/catalog.json",
);
const CATALOGO_REAL: Producto[] = JSON.parse(readFileSync(RUTA_CATALOGO_REAL, "utf-8"));
const TOTAL_CATALOGO = CATALOGO_REAL.length;
// Una categoría lista sus productos principales MÁS los que la traen como
// secundaria (sistemas completos de la hoja ESPECIALES).
const esDeCategoria = (p: Producto, categoria: string) =>
  p.categoria === categoria || (p.categoriasSecundarias ?? []).includes(categoria);
const TOTAL_BOCINAS = CATALOGO_REAL.filter((p) => esDeCategoria(p, "Bocinas")).length;
const TOTAL_MEMPHIS = CATALOGO_REAL.filter((p) => p.marca === "Memphis").length;
// brands.json/taxonomy.json solo cuentan productos activos (scripts/import-catalog.ts).
const TOTAL_PIONEER_ACTIVOS = CATALOGO_REAL.filter((p) => p.marca === "Pioneer" && p.activo).length;

test("getProduct: devuelve el producto por slug", async () => {
  const producto = await staticAdapter.getProduct("pioneer-dmh-ap6650bt");
  assert.ok(producto);
  assert.equal(producto?.sku, "DMH-AP6650BT");
});

test("getProduct: null si el slug no existe", async () => {
  const producto = await staticAdapter.getProduct("no-existe");
  assert.equal(producto, null);
});

test("listProducts: sin filtros devuelve el total real del catálogo", async () => {
  const { total } = await staticAdapter.listProducts({});
  assert.equal(total, TOTAL_CATALOGO);
});

test("listProducts: con pageSize suficiente, items.length cubre el total", async () => {
  const { items } = await staticAdapter.listProducts({ pageSize: TOTAL_CATALOGO });
  assert.equal(items.length, TOTAL_CATALOGO);
});

test("listProducts: filtra por categoria", async () => {
  const { items, total } = await staticAdapter.listProducts({ categoria: "Bocinas" });
  assert.equal(total, TOTAL_BOCINAS);
  assert.ok(items.every((p) => esDeCategoria(p, "Bocinas")));
});

test("listProducts: un producto sale también en el listado de sus categorías secundarias", async () => {
  const conSecundarias = CATALOGO_REAL.filter((p) => p.categoriasSecundarias);
  for (const producto of conSecundarias) {
    for (const categoria of producto.categoriasSecundarias ?? []) {
      const { items } = await staticAdapter.listProducts({ categoria, pageSize: TOTAL_CATALOGO });
      assert.ok(
        items.some((p) => p.sku === producto.sku),
        `${producto.sku} debería salir en ${categoria}`,
      );
    }
  }
});

test("listProducts: filtra por marca", async () => {
  const { items, total } = await staticAdapter.listProducts({ marca: "Memphis" });
  assert.equal(total, TOTAL_MEMPHIS);
  assert.ok(items.every((p) => p.marca === "Memphis"));
});

test("listProducts: pagina sin solaparse y sin perder el total real", async () => {
  const pageSize = 4;
  const pagina1 = await staticAdapter.listProducts({ page: 1, pageSize });
  const pagina2 = await staticAdapter.listProducts({ page: 2, pageSize });
  const pagina3 = await staticAdapter.listProducts({ page: 3, pageSize });

  const restantes = (pagina: number) =>
    Math.max(0, Math.min(pageSize, TOTAL_CATALOGO - pagina * pageSize));

  assert.equal(pagina1.total, TOTAL_CATALOGO);
  assert.equal(pagina2.total, TOTAL_CATALOGO);
  assert.equal(pagina1.items.length, restantes(0));
  assert.equal(pagina2.items.length, restantes(1));
  assert.equal(pagina3.items.length, restantes(2));

  const skusPagina1 = pagina1.items.map((p) => p.sku);
  const skusPagina2 = pagina2.items.map((p) => p.sku);
  assert.equal(
    skusPagina1.some((sku) => skusPagina2.includes(sku)),
    false,
  );
});

test("listProducts: page fuera de rango devuelve items vacíos, no un error", async () => {
  const { items, total } = await staticAdapter.listProducts({
    page: TOTAL_CATALOGO + 100,
    pageSize: 4,
  });
  assert.equal(total, TOTAL_CATALOGO);
  assert.deepEqual(items, []);
});

test("listProducts: sin orden no reordena — respeta el orden del catálogo", async () => {
  const sinOrden = await staticAdapter.listProducts({});
  const conAsc = await staticAdapter.listProducts({ orden: "precio_asc" });
  assert.notDeepEqual(
    sinOrden.items.map((p) => p.sku),
    conAsc.items.map((p) => p.sku),
  );
});

test("listProducts: orden relevancia pone los destacados primero", async () => {
  // Una sola página no alcanza: con pageSize por defecto los 24 primeros
  // pueden ser todos destacados y la prueba no vería el corte.
  const { total } = await staticAdapter.listProducts({ activo: true });
  const { items } = await staticAdapter.listProducts({
    activo: true,
    orden: "relevancia",
    pageSize: total,
  });

  const primerNoDestacado = items.findIndex((p) => !p.destacado);
  if (primerNoDestacado !== -1) {
    for (const producto of items.slice(primerNoDestacado)) {
      assert.equal(producto.destacado, false, `${producto.sku} destacado después de uno que no`);
    }
  }
});

test("listProducts: orden relevancia baja de precio dentro de cada bloque", async () => {
  const { total } = await staticAdapter.listProducts({ activo: true });
  const { items } = await staticAdapter.listProducts({
    activo: true,
    orden: "relevancia",
    pageSize: total,
  });

  for (let i = 1; i < items.length; i++) {
    // El precio solo puede subir al cruzar de destacados a no destacados.
    if (items[i].destacado === items[i - 1].destacado) {
      assert.ok(
        items[i].precioCents <= items[i - 1].precioCents,
        `${items[i].sku} más caro que ${items[i - 1].sku} dentro del mismo bloque`,
      );
    }
  }
});

test("listProducts: orden precio_asc ordena de menor a mayor precio", async () => {
  const { items } = await staticAdapter.listProducts({ orden: "precio_asc" });
  for (let i = 1; i < items.length; i++) {
    assert.ok(items[i].precioCents >= items[i - 1].precioCents);
  }
});

test("listProducts: orden precio_desc ordena de mayor a menor precio", async () => {
  const { items } = await staticAdapter.listProducts({ orden: "precio_desc" });
  for (let i = 1; i < items.length; i++) {
    assert.ok(items[i].precioCents <= items[i - 1].precioCents);
  }
});

test("listProducts: activo: true solo devuelve productos activos", async () => {
  const { items } = await staticAdapter.listProducts({ activo: true });
  assert.ok(items.every((p) => p.activo === true));
});

test("listProducts: activo: false solo devuelve productos inactivos", async () => {
  const { items } = await staticAdapter.listProducts({ activo: false });
  assert.ok(items.every((p) => p.activo === false));
});

test("listProducts: sin especificar activo, no filtra por ese campo — activo:true + activo:false = sin filtro", async () => {
  const sinFiltro = await staticAdapter.listProducts({});
  const soloActivos = await staticAdapter.listProducts({ activo: true });
  const soloInactivos = await staticAdapter.listProducts({ activo: false });
  // Prueba que la partición es exacta (ni se pierde ni se duplica nada),
  // sin depender de cuántos productos inactivos haya hoy en el catálogo.
  assert.equal(sinFiltro.total, soloActivos.total + soloInactivos.total);
});

test("listProducts: devuelve page y pageSize junto con items y total", async () => {
  const resultado = await staticAdapter.listProducts({ page: 2, pageSize: 4 });
  assert.equal(resultado.page, 2);
  assert.equal(resultado.pageSize, 4);
});

test("listBrands: devuelve las marcas distintas con su conteo", async () => {
  const brands = await staticAdapter.listBrands();
  // Contra los datos y no un número fijo: desactivar una marca entera no puede
  // frenar la publicación del catálogo.
  const conProductos = new Set(CATALOGO_REAL.filter((p) => p.activo).map((p) => p.marca));
  assert.equal(brands.length, conProductos.size);
  const pioneer = brands.find((b) => b.nombre === "Pioneer");
  assert.equal(pioneer?.cantidadProductos ?? 0, TOTAL_PIONEER_ACTIVOS);
});

test("listBrands: el conteo de CADA marca coincide con sus productos activos reales, no solo un ejemplo", async () => {
  const brands = await staticAdapter.listBrands();
  const activosPorMarca = new Map<string, number>();
  for (const p of CATALOGO_REAL) {
    if (!p.activo) continue;
    activosPorMarca.set(p.marca, (activosPorMarca.get(p.marca) ?? 0) + 1);
  }
  for (const brand of brands) {
    assert.equal(
      brand.cantidadProductos,
      activosPorMarca.get(brand.nombre) ?? 0,
      `"${brand.nombre}" debería contar solo sus productos activos`,
    );
  }
});

test("listCategories: devuelve las ocho categorías, cada una con su conteo de productos activos reales", async () => {
  const categorias = await staticAdapter.listCategories();
  assert.equal(categorias.length, 8);

  for (const categoria of categorias) {
    assert.equal(
      categoria.cantidadProductos,
      CATALOGO_REAL.filter((p) => p.activo && esDeCategoria(p, categoria.nombre)).length,
      `"${categoria.nombre}" debería contar solo sus productos activos`,
    );
  }
});

test("listCategories: las ocho categorías fijas de CATEGORIAS_SITIO aparecen siempre, tengan o no productos", async () => {
  const categorias = await staticAdapter.listCategories();
  for (const { slug, nombre } of CATEGORIAS_SITIO) {
    const categoria = categorias.find((c) => c.slug === slug);
    assert.ok(
      categoria,
      `"${slug}" debería aparecer en listCategories() aunque no tenga productos`,
    );
    assert.equal(categoria?.nombre, nombre);
    assert.ok((categoria?.cantidadProductos ?? -1) >= 0);
  }
});

test("las firmas son asíncronas: devuelven una Promise", () => {
  assert.ok(staticAdapter.getProduct("x") instanceof Promise);
  assert.ok(staticAdapter.listProducts({}) instanceof Promise);
  assert.ok(staticAdapter.listBrands() instanceof Promise);
  assert.ok(staticAdapter.listCategories() instanceof Promise);
});
