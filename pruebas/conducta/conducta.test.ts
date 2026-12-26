// El banco de conducta: cómo se entiende HOY cada frase de frases.ts, guardado
// en los .txt de esta carpeta. La prueba falla si algo cambia.
//
// Existe porque las reglas que leen texto libre se pisan entre sí: un arreglo
// para una frase cambiaba la lectura de otras cientos sin que nadie lo viera, y
// las pruebas de ejemplo seguían en verde.
//
// Si falla, mire cada línea «antes → ahora». Si TODAS son el cambio buscado:
//
//   ACTUALIZAR_CONDUCTA=1 node --no-warnings --test pruebas/conducta/conducta.test.ts
//
// y revise el diff de los .txt antes de commitear. Usa la copia fija de
// pruebas/datos.ts, así que publicar el catálogo no la mueve.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";

import { buscar } from "../../lib/busqueda/busqueda.ts";
import { tarjetasBuscables } from "../../lib/catalog/buscables.ts";
import { compararRelevancia } from "../../lib/catalog/orden.ts";
import {
  conversacionInicial,
  crearContexto,
  responderEnConversacion,
} from "../../lib/chat/panel.ts";
import type { Bloque } from "../../lib/chat/tipos.ts";
import { armarDatosVehiculos } from "../../lib/vehiculos/datos.ts";
import { armarContextoBot } from "../../lib/whatsappBot/catalogo.ts";
import { ejecutarHerramienta } from "../../lib/whatsappBot/herramientas.ts";
import { revisarRespuesta } from "../../lib/whatsappBot/seguridad.ts";
import { MARCAS, PRODUCTOS_ACTIVOS, TODOS_LOS_PRODUCTOS, VEHICULOS } from "../datos.ts";
import { BUSQUEDAS, CONVERSACIONES, RESPUESTAS_DEL_BOT, VERSIONES } from "./frases.ts";

type Linea = readonly [clave: string, valor: string];

const plano = (texto: string) => texto.replace(/ /g, " ").replace(/[\t\r\n]+/g, " ");
const recortar = (texto: string, largo: number) =>
  texto.length > largo ? `${texto.slice(0, largo)}…` : texto;

function comprobar(nombre: string, lineas: Linea[]) {
  const archivo = new URL(`./${nombre}.txt`, import.meta.url);
  const salida = lineas.map(([c, v]) => `${c}\t${plano(v)}`).join("\n") + "\n";
  if (process.env.ACTUALIZAR_CONDUCTA) {
    writeFileSync(archivo, salida);
    return;
  }
  const antes = new Map(
    readFileSync(archivo, "utf-8")
      .split(/\r?\n/)
      .filter(Boolean)
      .map((l) => l.split("\t") as [string, string]),
  );
  const ahora = new Map(lineas.map(([c, v]) => [c, plano(v)]));
  const cambios = [...new Set([...antes.keys(), ...ahora.keys()])]
    .filter((c) => antes.get(c) !== ahora.get(c))
    .map(
      (c) =>
        `${c}\n    antes: ${antes.get(c) ?? "(nueva)"}\n    ahora: ${ahora.get(c) ?? "(ya no está)"}`,
    );
  assert.equal(
    cambios.length,
    0,
    `${cambios.length} frases se entienden distinto (${nombre}.txt). Revise CADA una; si todas son lo buscado, corra con ACTUALIZAR_CONDUCTA=1.\n` +
      cambios.slice(0, 25).join("\n"),
  );
}

const productos = tarjetasBuscables(PRODUCTOS_ACTIVOS);

test("banco de conducta: la búsqueda", () => {
  comprobar(
    "busqueda",
    BUSQUEDAS.map((q) => {
      const r = buscar(productos, q, compararRelevancia);
      const primeros = r.productos.slice(0, 3).map((p) => p.sku);
      return [
        JSON.stringify(q),
        [
          r.modo,
          String(r.productos.length),
          `{${r.aplicados.join("; ")}}`,
          r.correccion ? `corrige «${r.correccion}»` : "",
          r.cercania ?? "",
          primeros.join(","),
        ]
          .filter(Boolean)
          .join(" "),
      ];
    }),
  );
});

function resumirBloque(b: Bloque): string {
  switch (b.tipo) {
    case "texto":
      return `T:${recortar(b.texto, 90)}${b.enlace ? ` →${b.enlace.href}` : ""}`;
    case "filtros":
      return `F:${b.modo} {${b.aplicados.join("; ")}} ${b.correccion ?? ""} ${b.cercania ?? ""}`.trim();
    case "productos":
      return `P${b.total}:${b.skus.slice(0, 3).join(",")} →${b.verTodosHref}${b.datos ? " +datos" : ""}`;
    case "opciones":
      return `O:${recortar(b.opciones.map((o) => o.etiqueta).join("|"), 90)}`;
    case "acotar":
      return `A:${b.grupos.map((g) => g.titulo).join("|")}`;
    case "whatsapp":
      return `W:${b.etiqueta}`;
  }
}

test("banco de conducta: el chat", () => {
  const marcas = MARCAS.map((m) => ({ nombre: m.nombre, slug: m.slug }));
  const contexto = crearContexto(
    {
      productos,
      marcas,
      fichas: Object.fromEntries(PRODUCTOS_ACTIVOS.map((p) => [p.sku, p.specsFicha])),
    },
    armarDatosVehiculos(VEHICULOS, TODOS_LOS_PRODUCTOS),
    { telefono: "+502 0000-0000" },
  );
  const lineas: Linea[] = [];
  for (const mensajes of CONVERSACIONES) {
    let conversacion = conversacionInicial("banco");
    const dicho: string[] = [];
    for (const texto of mensajes) {
      dicho.push(texto);
      conversacion = responderEnConversacion(
        conversacion,
        { tipo: "texto", texto },
        contexto,
      ).conversacion;
      const ultimo = conversacion.mensajes.at(-1);
      const respuesta = ultimo?.autor === "bot" ? ultimo.bloques : [];
      lineas.push([JSON.stringify(dicho), respuesta.map(resumirBloque).join(" · ")]);
    }
  }
  // Una conversación que empieza como otra repite sus primeras líneas.
  comprobar("chat", [...new Map(lineas)]);
});

test("banco de conducta: la versión del vehículo y las respuestas del bot", async () => {
  const contexto = armarContextoBot(TODOS_LOS_PRODUCTOS, VEHICULOS, MARCAS);
  const lineas: Linea[] = [];
  for (const [texto, version] of VERSIONES) {
    const r = await ejecutarHerramienta("compatibilidad_vehiculo", { texto, version }, contexto);
    const j = JSON.parse(r.resultado) as {
      error?: string;
      falta?: string;
      noReconocido?: string;
      noEstaEnLaGuia?: unknown;
      vehiculo?: string;
    };
    lineas.push([
      JSON.stringify([texto, version]),
      j.error
        ? `error: ${recortar(j.error, 90)}`
        : j.falta
          ? `falta ${j.falta}${j.noReconocido ? ` (no está «${j.noReconocido}»)` : ""}`
          : j.noEstaEnLaGuia
            ? "no está en la guía"
            : (j.vehiculo ?? "?"),
    ]);
  }
  const permitidos = { productos: new Set([309500]), otros: new Set<number>() };
  for (const texto of RESPUESTAS_DEL_BOT) {
    const motivo = revisarRespuesta(texto, permitidos);
    lineas.push([JSON.stringify(texto), motivo ? `rechazada: ${recortar(motivo, 80)}` : "pasa"]);
  }
  comprobar("bot", lineas);
});
