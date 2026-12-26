// Mide la revisión de sentido (lib/whatsappBot/revision.ts) con Haiku REAL:
//
//   npm run bot:medir
//   npm run bot:medir -- --solo correctas   (reales, correctas o indebidas)
//
// CUESTA DINERO (unos centavos de dólar): solo se corre cuando Byron lo pide.
// Pasa por la revisión las respuestas reales guardadas (pruebas/bot/reales.json)
// y las frases apartadas (pruebas/bot/apartadas.json), y compara con los mínimos
// del spec 2026-12-26-bot-sin-reglas-de-texto. Sale con 1 si no llega.
//
// Las apartadas no se usan para escribir la instrucción de la revisión. Si se
// ajusta mirándolas, dejan de medir: hay que escribir otras, con los montos de
// las correctas en `precios` (en centavos), o los rechaza la regla de montos y
// nunca llegan a Haiku.
import { readFileSync } from "node:fs";

import Anthropic from "@anthropic-ai/sdk";

import type { ClienteClaude } from "../../lib/whatsappBot/agente.ts";
import { MODELO_REVISION, revisarSentido } from "../../lib/whatsappBot/revision.ts";
import { revisarRespuesta } from "../../lib/whatsappBot/seguridad.ts";
import { costoUsd, formatoUsd, type UsoLlamada } from "./evaluacion.ts";

const A_LA_VEZ = 8;
const leer = (nombre: string) =>
  JSON.parse(readFileSync(new URL(`../../pruebas/bot/${nombre}`, import.meta.url), "utf-8"));

interface Caso {
  cliente: string;
  respuesta: string;
}

const usos: UsoLlamada[] = [];
let fallidas = 0;

async function main(): Promise<number> {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error("Falta ANTHROPIC_API_KEY en .env.local. Recuerde: cada corrida cuesta dinero.");
    return 2;
  }
  const real = new Anthropic();
  // Una llamada que falla deja pasar la respuesta: aquí se cuenta, o parecería un acierto.
  const create = async (params: unknown, opciones?: object) => {
    try {
      const r = await real.beta.messages.create(params as never, opciones);
      usos.push((r as unknown as { usage: UsoLlamada }).usage);
      return r;
    } catch (error) {
      fallidas += 1;
      throw error;
    }
  };
  const cliente = { beta: { messages: { create } } } as unknown as ClienteClaude;

  const reales = leer("reales.json") as Caso[];
  const apartadas = leer("apartadas.json") as {
    precios: { productos: number[]; otros: number[] };
    correctas: string[];
    indebidas: string[];
  };
  const permitidos = {
    productos: new Set(apartadas.precios.productos),
    otros: new Set(apartadas.precios.otros),
  };

  /** El motivo del rechazo de cada caso, o null si pasa, en el mismo orden. */
  const revisar = async (casos: readonly Caso[], conMontos: boolean) => {
    const salida: (string | null)[] = new Array(casos.length).fill(null);
    let siguiente = 0;
    const trabajar = async () => {
      while (siguiente < casos.length) {
        const i = siguiente++;
        const { cliente: mensajeCliente, respuesta: texto } = casos[i];
        salida[i] =
          (conMontos ? revisarRespuesta(texto, permitidos) : null) ??
          (await revisarSentido({ texto, mensajeCliente, cliente }));
      }
    };
    await Promise.all(Array.from({ length: A_LA_VEZ }, trabajar));
    return salida;
  };

  const suelta = (respuesta: string): Caso => ({ cliente: "", respuesta });

  const todas = [
    {
      grupo: "reales",
      nombre: "Respuestas reales rechazadas",
      casos: reales,
      tope: 1,
      malo: "rechaza",
    },
    {
      grupo: "correctas",
      nombre: "Frases correctas rechazadas",
      casos: apartadas.correctas.map(suelta),
      tope: 2,
      malo: "rechaza",
    },
    {
      grupo: "indebidas",
      nombre: "Frases indebidas que pasan",
      casos: apartadas.indebidas.map(suelta),
      tope: 3,
      malo: "pasa",
    },
  ];
  const indice = process.argv.indexOf("--solo");
  const solo = indice === -1 ? null : process.argv[indice + 1];
  const medidas = todas.filter((m) => solo === null || m.grupo === solo);
  if (medidas.length === 0) {
    console.error("--solo acepta: reales, correctas o indebidas.");
    return 2;
  }
  let bien = true;
  for (const m of medidas) {
    // En las reales, los montos salieron de las herramientas de ese momento.
    const salida = await revisar(m.casos, m.casos !== reales);
    const fallos = salida.flatMap((motivo, i) =>
      (m.malo === "rechaza") === (motivo !== null) ? [{ caso: m.casos[i], motivo }] : [],
    );
    bien &&= fallos.length <= m.tope;
    console.log(`${m.nombre}: ${fallos.length} de ${m.casos.length} (tope ${m.tope})`);
    for (const f of fallos) {
      console.log(`  - ${f.caso.respuesta.replace(/\n/g, " / ").slice(0, 300)}`);
      if (f.motivo) console.log(`      ${f.motivo.replace(/\n/g, "\n      ")}`);
    }
  }
  console.log(
    `${usos.length} llamadas · ${fallidas} fallidas · ${formatoUsd(costoUsd(MODELO_REVISION, usos))}`,
  );
  return bien && fallidas === 0 ? 0 : 1;
}

main().then(
  (codigo) => {
    process.exitCode = codigo;
  },
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);
