// Evaluación del bot de WhatsApp con Claude REAL (spec § Pruebas):
//
//   npm run bot:evaluar -- [--modelo claude-haiku-5-5] [--esfuerzo medium] [--solo mazda-sin-caja]
//
// CUESTA DINERO: cada turno es una o varias llamadas a la API de Anthropic.
// Solo se corre cuando Byron lo pide. No envía nada por WhatsApp y no toca
// Redis: el historial y los precios del chat viven en memoria, por
// conversación. Usa el mismo `responderTurno`, el mismo catálogo
// (`cargarContextoBot`) y los mismos datos del negocio (`datosNegocio`, de las
// variables BUSINESS_* de .env.local) que el webhook.
//
// Imprime, por turno: lo que escribió el cliente, el resultado (texto,
// traspaso o traspaso silencioso con su causa), lo que el cliente vería y el
// costo de ese turno según `usage`; al final, el costo total. Un traspaso
// termina la conversación, como en producción (el chat pasa a Byron).
//
// Lo puro (argumentos, conversaciones, costo) vive en evaluacion.ts.

import Anthropic from "@anthropic-ai/sdk";

import { responderTurno, type ClienteClaude } from "../../lib/whatsappBot/agente.ts";
import type { EntradaHistorial } from "../../lib/whatsappBot/almacen.ts";
import { cargarContextoBot } from "../../lib/whatsappBot/catalogo.ts";
import { sumarPrecios, type PreciosDelChat } from "../../lib/whatsappBot/dueno.ts";
import { datosNegocio } from "../../lib/whatsappBot/instrucciones.ts";
import { MODELO_REVISION, revisarSentido, revisionActiva } from "../../lib/whatsappBot/revision.ts";
import { PLAZO_LLAMADA_MS } from "../../lib/whatsappBot/ruta.ts";
import { avisoDe } from "../../lib/whatsappBot/procesar.ts";
import {
  AYUDA,
  conversacionesElegidas,
  costoUsd,
  formatoUsd,
  leerArgumentos,
  type UsoLlamada,
} from "./evaluacion.ts";

/** El cliente real, anotando el `usage` de cada llamada en `registro`. */
function clienteQueMide(real: Anthropic, registro: UsoLlamada[]): ClienteClaude {
  const crear = real.beta.messages.create.bind(real.beta.messages) as (
    params: unknown,
    opciones?: object,
  ) => Promise<{ usage: UsoLlamada }>;
  const create = async (params: unknown, opciones?: object) => {
    const respuesta = await crear(params, opciones);
    registro.push(respuesta.usage);
    return respuesta;
  };
  return { beta: { messages: { create } } } as unknown as ClienteClaude;
}

function sangria(texto: string): string {
  return texto
    .split("\n")
    .map((l) => `    ${l}`)
    .join("\n");
}

async function main(): Promise<number> {
  const opciones = leerArgumentos(process.argv.slice(2), process.env);
  if ("error" in opciones) {
    console.error(`${opciones.error}\n\n${AYUDA}`);
    return 2;
  }
  if (opciones.ayuda) {
    console.log(AYUDA);
    return 0;
  }
  const conversaciones = conversacionesElegidas(opciones.solo);
  if (opciones.lista) {
    for (const c of conversaciones) console.log(`${c.id}: ${c.turnos.join(" / ")}`);
    return 0;
  }
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error(
      "Falta ANTHROPIC_API_KEY. Póngala en .env.local (el script la lee de ahí) o en el entorno. " +
        "Recuerde: cada corrida cuesta dinero.",
    );
    return 2;
  }

  const { config } = opciones;
  const real = new Anthropic({ timeout: PLAZO_LLAMADA_MS, maxRetries: 1 });
  const ctx = await cargarContextoBot();
  const negocio = datosNegocio(process.env);

  console.log(
    `Evaluación del bot · ${config.modelo} · esfuerzo ${config.esfuerzo} · ` +
      `${conversaciones.length} conversaciones (Claude real, con costo)\n`,
  );

  const todos: UsoLlamada[] = [];
  // Aparte: la revisión de sentido usa siempre su propio modelo.
  const deRevision: UsoLlamada[] = [];
  const revisor = clienteQueMide(real, deRevision);
  for (const conv of conversaciones) {
    console.log(`=== ${conv.id} ===`);
    console.log(`Revisar: ${conv.espera}`);
    const historial: EntradaHistorial[] = [];
    let precios: PreciosDelChat = { productos: [], otros: [] };

    for (const [i, mensaje] of conv.turnos.entries()) {
      const ahora = new Date();
      historial.push({ autor: "cliente", texto: mensaje, ts: ahora.getTime() });
      const usos: UsoLlamada[] = [];
      const inicio = Date.now();
      const r = await responderTurno({
        historial,
        config,
        ctx,
        negocio,
        preciosPrevios: precios,
        ahora,
        cliente: clienteQueMide(real, usos),
        ...(revisionActiva(process.env)
          ? {
              revisar: (texto: string, mensajeCliente: string) =>
                revisarSentido({ texto, mensajeCliente, cliente: revisor }),
            }
          : {}),
      });
      todos.push(...usos);

      console.log(`\n  [${i + 1}] Cliente: ${mensaje}`);
      const costo = formatoUsd(costoUsd(config.modelo, usos));
      const medida = `${usos.length} llamada(s), ${((Date.now() - inicio) / 1000).toFixed(1)} s, ${costo}`;
      if (r.tipo === "texto") {
        console.log(`  Resultado: texto (${medida})`);
        console.log(sangria(r.texto));
        historial.push({ autor: "bot", texto: r.texto, ts: Date.now() });
        precios = sumarPrecios(precios, r.precios);
        continue;
      }
      if (r.tipo === "traspaso") {
        console.log(`  Resultado: traspaso, motivo «${r.motivo}» (${medida})`);
        console.log(sangria(avisoDe(r)));
      } else {
        const extra = [
          r.status !== undefined ? `status ${r.status}` : "",
          r.errorTipo ? `tipo ${r.errorTipo}` : "",
        ]
          .filter(Boolean)
          .join(", ");
        console.log(
          `  Resultado: traspaso silencioso, causa ${r.causa}${extra ? ` (${extra})` : ""} (${medida})`,
        );
        console.log("    (el cliente no recibe nada; el chat pasa a Byron)");
        if (r.descartada) {
          console.log(`  Descartada:\n${sangria(r.descartada.texto)}`);
          console.log(`  Por qué:\n${sangria(r.descartada.porque)}`);
        }
      }
      const quedan = conv.turnos.length - i - 1;
      if (quedan > 0) console.log(`  (el chat pasó a Byron: ${quedan} turno(s) sin correr)`);
      break;
    }
    console.log("");
  }

  console.log(
    `Revisión de sentido: ${deRevision.length} llamadas · ` +
      formatoUsd(costoUsd(MODELO_REVISION, deRevision)),
  );
  console.log(
    `Total sin la revisión: ${todos.length} llamadas · ${formatoUsd(costoUsd(config.modelo, todos))} ` +
      "(precios de lista, ver PRECIOS_MTOK en scripts/bot/evaluacion.ts)",
  );
  return 0;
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
