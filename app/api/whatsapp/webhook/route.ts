import Anthropic from "@anthropic-ai/sdk";
import { after } from "next/server";

import { responderTurno } from "@/lib/whatsappBot/agente.ts";
import { crearAlmacenUpstash } from "@/lib/whatsappBot/almacen.ts";
import { cargarContextoBot } from "@/lib/whatsappBot/catalogo.ts";
import { leerEntornoBot, type EntornoBot } from "@/lib/whatsappBot/config.ts";
import { datosNegocio } from "@/lib/whatsappBot/instrucciones.ts";
import { revisarSentido, revisionActiva } from "@/lib/whatsappBot/revision.ts";
import { enviarTexto } from "@/lib/whatsappBot/zernio.ts";
import type { Dependencias } from "@/lib/whatsappBot/procesar.ts";
import {
  PLAZO_LLAMADA_MS,
  clienteConPlazo,
  manejarPost,
  venceClaude,
} from "@/lib/whatsappBot/ruta.ts";

// Webhook de Zernio para WhatsApp (specs docs/superpowers/specs/2026-12-21-bot-zernio-design.md
// y 2026-12-17-bot-whatsapp-design.md § Recorrido de un mensaje). La lógica y sus pruebas viven en lib/whatsappBot/ruta.ts;
// aquí solo se arman las piezas reales: Upstash, Zernio y Claude.
//
// Nada se construye al importar: sin variables del bot el build pasa y la ruta
// responde 200 sin tocar la red. Solo hay POST: Zernio no hace desafío de suscripción.

// Literal: Next lo lee sin ejecutar el módulo. Debe coincidir con
// DURACION_MAXIMA_S (ruta.ts; ruta.test.ts lo comprueba).
export const maxDuration = 300;

// El cliente no guarda nada de un chat: se reutiliza entre invocaciones. Toma
// ANTHROPIC_API_KEY del entorno. Los valores de aquí son el defecto; cada
// llamada los ajusta a lo que queda de la invocación (clienteConPlazo).
let anthropic: Anthropic | null = null;
function clienteAnthropic(): Anthropic {
  anthropic ??= new Anthropic({ timeout: PLAZO_LLAMADA_MS, maxRetries: 1 });
  return anthropic;
}

function dependenciasReales(inicio: number): (entorno: EntornoBot) => Dependencias {
  return (entorno) => ({
    // Uno por evento: el token del candado vive en la instancia (procesar.ts).
    almacen: crearAlmacenUpstash(),
    entorno,
    enviar: (destino, texto) => enviarTexto(destino, texto, entorno),
    turno: async (e) => {
      const cliente = clienteConPlazo(clienteAnthropic(), venceClaude(inicio));
      return responderTurno({
        ...e,
        // Memorizado por proceso (catalogo.ts): el catálogo no cambia entre deploys.
        ctx: await cargarContextoBot(),
        negocio: datosNegocio(process.env),
        cliente,
        ...(revisionActiva(process.env)
          ? {
              revisar: (texto: string, mensajeCliente: string) =>
                revisarSentido({ texto, mensajeCliente, cliente }),
            }
          : {}),
      });
    },
    esperar: (ms) => new Promise((r) => setTimeout(r, ms)),
    ahora: () => new Date(),
  });
}

export async function POST(req: Request) {
  const inicio = Date.now();
  // Una sola lectura del cuerpo: la firma se verifica sobre estos bytes, tal cual.
  const cuerpo = new Uint8Array(await req.arrayBuffer());
  const cabeceras = {
    id: req.headers.get("webhook-id"),
    timestamp: req.headers.get("webhook-timestamp"),
    firma: req.headers.get("webhook-signature"),
  };
  return manejarPost(cuerpo, cabeceras, {
    entorno: leerEntornoBot(process.env),
    inicio,
    programar: after,
    crearDeps: dependenciasReales(inicio),
  });
}
