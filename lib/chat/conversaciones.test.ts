// Conversaciones típicas contra la copia fija del catálogo (pruebas/datos.ts), como
// lib/busqueda/consultas.test.ts: se comprueban cualidades de lo que sale
// —categoría, medida, marca, orden— y no skus, que cambian con el libro.
import test from "node:test";
import assert from "node:assert/strict";

import type { ProductoBuscable } from "../busqueda/busqueda.ts";
import { tarjetasBuscables } from "../catalog/buscables.ts";
import { perteneceACategoria } from "../catalog/categorias.ts";
import { armarDatosVehiculos } from "../vehiculos/datos.ts";
import { MARCAS, PRODUCTOS_ACTIVOS, TODOS_LOS_PRODUCTOS, VEHICULOS } from "../../pruebas/datos.ts";
import { ESTADO_INICIAL, responder } from "./motor.ts";
import { crearContexto } from "./panel.ts";
import type { Bloque } from "./tipos.ts";

const todos = PRODUCTOS_ACTIVOS;
const marcas = MARCAS.map((m) => ({ nombre: m.nombre, slug: m.slug }));
const contexto = crearContexto(
  {
    productos: tarjetasBuscables(todos),
    marcas,
    fichas: Object.fromEntries(todos.map((p) => [p.sku, p.specsFicha])),
  },
  // Los vehículos reales también, como en el panel: ninguna de estas
  // conversaciones debe caer en «¿qué le queda a mi carro?» sin pedirlo.
  armarDatosVehiculos(VEHICULOS, TODOS_LOS_PRODUCTOS),
  {},
);
const porSku = new Map((contexto.productos ?? []).map((p) => [p.sku, p]));

function conversar(mensajes: string[]) {
  let estado = ESTADO_INICIAL;
  return mensajes.map((m) => {
    const r = responder(estado, { tipo: "texto", texto: m }, contexto);
    estado = r.estado;
    return r;
  });
}

const textos = (bloques: Bloque[]) => bloques.flatMap((b) => (b.tipo === "texto" ? [b.texto] : []));
function mostrados(bloques: Bloque[]): ProductoBuscable[] {
  const b = bloques.find((x) => x.tipo === "productos");
  return b?.tipo === "productos"
    ? b.skus.map((s) => porSku.get(s)).filter((p) => p !== undefined)
    : [];
}

test("subwoofers → 12 → solo memphis → más baratos → precio del primero → agrégalo", () => {
  const [r1, r2, r3, r4, r5, r6] = conversar([
    "subwoofers",
    "12",
    "solo memphis",
    "más baratos",
    "¿cuánto cuesta el primero?",
    "agrégalo",
  ]);
  assert.match(textos(r1.bloques)[0], /^Hay \d+ resultados\. ¿Qué medida buscas\?$/);
  const doce = mostrados(r2.bloques);
  assert.ok(doce.length > 0);
  assert.ok(doce.every((p) => p.pulgadas === 12 && perteneceACategoria(p, "Subwoofers")));
  const memphis = mostrados(r3.bloques);
  assert.ok(memphis.length > 0 && memphis.every((p) => p.marca === "Memphis" && p.pulgadas === 12));
  const baratos = mostrados(r4.bloques).map((p) => p.precioCents);
  assert.deepEqual(
    baratos,
    [...baratos].sort((a, b) => a - b),
  );
  const primero = mostrados(r4.bloques)[0];
  assert.ok(textos(r5.bloques).some((t) => t.startsWith(`${primero.nombre} cuesta Q`)));
  assert.equal(textos(r6.bloques)[0], `Aquí está ${primero.nombre} para agregarlo al carrito.`);
});

test("amplificador → de 4 canales → los disponibles → muéstrame más", () => {
  const [, r2, r3, r4] = conversar([
    "amplificador",
    "de 4 canales",
    "los disponibles",
    "muéstrame más",
  ]);
  const cuatro = mostrados(r2.bloques);
  assert.ok(cuatro.length > 0 && cuatro.every((p) => p.canales === 4));
  const disponibles = mostrados(r3.bloques);
  assert.ok(disponibles.every((p) => p.canales === 4 && p.disponibilidad === "disponible"));
  // Página siguiente, o el aviso de que no hay más.
  const t = textos(r4.bloques)[0];
  assert.ok(/^Del 6 al \d+ de \d+\.$/.test(t) || /^Ya te mostré los \d+\.$/.test(t), t);
});

test("bocinas → (pregunta la medida) → 6.5 → y de rockford?", () => {
  const [r1, r2, r3] = conversar(["bocinas", "6.5", "y de rockford?"]);
  assert.match(textos(r1.bloques)[0], /¿Qué medida buscas\?$/);
  assert.ok(mostrados(r2.bloques).every((p) => p.pulgadas === 6.5));
  const rockford = mostrados(r3.bloques);
  assert.ok(
    rockford.length > 0 &&
      rockford.every((p) => p.marca === "Rockford Fosgate" && p.pulgadas === 6.5),
  );
});

test("sub 12 → gracias → y de 10? → un tema → y de 8? ya es búsqueda nueva", () => {
  const [, r2, r3, r4, r5] = conversar([
    "sub 12",
    "gracias",
    "y de 10?",
    "¿envían a Quetzaltenango?",
    "y de 8?",
  ]);
  assert.deepEqual(textos(r2.bloques), ["Con gusto. ¿Te ayudo con algo más?"]);
  assert.match(textos(r3.bloques)[0], /^Cambié 12" por 10"\./);
  assert.ok(mostrados(r3.bloques).every((p) => p.pulgadas === 10));
  assert.equal(r4.estado.busqueda, undefined);
  assert.ok(!textos(r5.bloques).some((t) => t.startsWith("Cambié") || t.startsWith("Ahora")));
});

test("conversación: lo negado se quita de la búsqueda en curso, no se elige", () => {
  for (const frase of ["que no sean memphis", "no quiero memphis", "sin memphis"]) {
    const [, r] = conversar(["bocinas", frase]);
    assert.equal(textos(r.bloques)[0].split(".")[0], "Quité Memphis", frase);
    const lista = mostrados(r.bloques);
    assert.ok(lista.length > 0, frase);
    assert.ok(
      lista.every((p) => p.marca !== "Memphis" && perteneceACategoria(p, "Bocinas")),
      frase,
    );
  }
  // Una medida o la caja negadas no filtran: la búsqueda sigue como estaba y
  // no se anuncia nada quitado.
  for (const [antes, frase] of [
    ["bocinas", "no de 6.5"],
    ["subwoofers", "sin caja"],
    ["subwoofers", "sin cajon"],
    ["bocinas", "menos de 12"],
  ]) {
    const [r1, r2] = conversar([antes, frase]);
    assert.deepEqual(r2.estado.busqueda?.base, r1.estado.busqueda?.base, frase);
    assert.deepEqual(r2.estado.busqueda?.acotes, r1.estado.busqueda?.acotes, frase);
    assert.ok(!textos(r2.bloques).some((t) => /Quité|Sin caja/.test(t)), frase);
  }
  // «no, Memphis» corrige: es Memphis lo que quiere.
  const [, corrige] = conversar(["bocinas", "no, memphis"]);
  assert.ok(mostrados(corrige.bloques).every((p) => p.marca === "Memphis"));
});

test("conversación: instalarlo, los días, el catálogo, «cuánto?» e «info» se entienden", () => {
  const primero = (mensaje: string) => textos(conversar([mensaje])[0].bloques)[0] ?? "";
  for (const mensaje of ["cuanto cuesta instalarlo", "cuanto sale la instalada"]) {
    assert.match(primero(mensaje), /instalación básica/i, mensaje);
  }
  for (const mensaje of ["abren domingo?", "puedo pasar hoy?", "abren sabado"]) {
    assert.doesNotMatch(primero(mensaje), /No encontramos/, mensaje);
    assert.equal(mostrados(conversar([mensaje])[0].bloques).length, 0, mensaje);
  }
  for (const mensaje of ["me pasas el catalogo", "info", "informacion", "cuanto?", "hay promo?"]) {
    assert.doesNotMatch(primero(mensaje), /No encontramos/, mensaje);
    assert.equal(mostrados(conversar([mensaje])[0].bloques).length, 0, mensaje);
  }
});

test("conversación: una marca excluida se puede volver a pedir, y «quita los filtros» la devuelve", () => {
  const hayMemphis = (bloques: Bloque[]) => textos(bloques).join(" ");
  const [, , soloJbl] = conversar(["bocinas", "no memphis", "solo jbl"]);
  assert.ok(mostrados(soloJbl.bloques).length > 0);
  assert.ok(mostrados(soloJbl.bloques).every((p) => p.marca === "JBL"));
  for (const quitar of ["quita la marca", "quita los filtros"]) {
    const [antes, , despues] = conversar(["bocinas", "no memphis", quitar]);
    assert.deepEqual(despues.estado.busqueda?.base, antes.estado.busqueda?.base, quitar);
  }
  const [, , , memphis] = conversar(["bocinas", "no memphis", "no kbt", "solo memphis"]);
  assert.ok(mostrados(memphis.bloques).length > 0, hayMemphis(memphis.bloques));
  assert.ok(mostrados(memphis.bloques).every((p) => p.marca === "Memphis"));
});

test("conversación: «instalado» junto al precio o al producto no tapa la respuesta", () => {
  const todo = (bloques: Bloque[]) => textos(bloques).join(" ");
  const [precio] = conversar(["cuanto cuesta el MJP1244 instalado"]);
  assert.match(todo(precio.bloques), /cuesta Q/);
  assert.match(todo(precio.bloques), /instalación básica/i);
  const [, despues] = conversar(["MJP1244", "y cuanto sale ya instalado"]);
  assert.match(todo(despues.bloques), /cuesta Q/);
  assert.match(todo(despues.bloques), /instalación básica/i);
  for (const mensaje of ["pantalla instalada", "subwoofers 12 instalados"]) {
    const [r] = conversar([mensaje]);
    assert.ok(mostrados(r.bloques).length > 0, mensaje);
    assert.match(todo(r.bloques), /instalación básica/i, mensaje);
  }
  // Sin producto nombrado sigue siendo la pregunta por la instalación.
  for (const mensaje of ["ya vienen instaladas?", "cuanto sale la instalada", "me lo instalan"]) {
    const [r] = conversar([mensaje]);
    assert.equal(mostrados(r.bloques).length, 0, mensaje);
    assert.match(todo(r.bloques), /instalación básica/i, mensaje);
  }
});

test("conversación: «me puede pasar las marcas» no es el teléfono; los feriados no son productos", () => {
  const primero = (mensaje: string) => textos(conversar([mensaje])[0].bloques)[0] ?? "";
  for (const mensaje of [
    "me puede pasar el catalogo",
    "me puede pasar las marcas",
    "me puede pasar los productos",
  ]) {
    assert.doesNotMatch(primero(mensaje), /Teléfono/, mensaje);
    assert.doesNotMatch(primero(mensaje), /No encontramos/, mensaje);
  }
  for (const mensaje of [
    "puedo pasar manana?",
    "abren el 25 de diciembre?",
    "abren el 31?",
    "atienden el 1 de enero?",
    "tienen ofertas este mes?",
    "feliz navidad",
    "hola feliz navidad",
    "felices fiestas",
    "feliz año nuevo",
    "me pasa la ubicacion",
    "en que zona estan?",
    "buenas, info",
  ]) {
    assert.equal(mostrados(conversar([mensaje])[0].bloques).length, 0, mensaje);
    assert.doesNotMatch(primero(mensaje), /No encontramos/, mensaje);
  }
});

test("conversación: «radio para escape» pregunta el año del Ford Escape", () => {
  const [r] = conversar(["radio para escape"]);
  assert.match(textos(r.bloques)[0] ?? "", /Escape/);
  assert.equal(mostrados(r.bloques).length, 0);
});

test("conversación: «2000 o más» sigue la búsqueda y «nada que no sea JBL» pide JBL", () => {
  const [, piso] = conversar(["bocinas", "2000 o mas"]);
  assert.match(textos(piso.bloques)[0] ?? "", /desde Q\s?2,000\.00/);
  assert.ok(mostrados(piso.bloques).every((p) => p.precioCents >= 200000));
  const [, jbl] = conversar(["bocinas", "no quiero nada que no sea jbl"]);
  assert.ok(mostrados(jbl.bloques).length > 0);
  assert.ok(mostrados(jbl.bloques).every((p) => p.marca === "JBL"));
});
