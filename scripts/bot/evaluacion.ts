// Lo puro de `npm run bot:evaluar` (scripts/bot/evaluar.ts): los argumentos,
// las conversaciones que se le corren al bot y la cuenta del costo. Sin red,
// sin disco y sin efectos al importar: lo prueba evaluacion.test.ts.
//
// Las conversaciones salen del spec (docs/superpowers/specs/2026-12-17-bot-whatsapp-design.md,
// § Para qué y § Pruebas): las 12 preguntas reales de Byron, una por
// conversación, y seis de varios turnos. Lo que dice el cliente está escrito a
// mano y no depende de lo que conteste el bot; `espera` es lo que hay que
// revisar a ojo en la respuesta, no una afirmación que el script compruebe.

import {
  configInicial,
  configValida,
  ESFUERZOS_BOT,
  MODELOS_BOT,
  type ConfigBot,
  type EntornoCrudo,
  type ModeloBot,
} from "../../lib/whatsappBot/config.ts";

export interface Conversacion {
  id: string;
  /** Lo que escribe el cliente, un mensaje por turno. */
  turnos: string[];
  /** Qué revisar en las respuestas. */
  espera: string;
}

export const CONVERSACIONES: readonly Conversacion[] = [
  // Las 12 preguntas de Byron (spec § Para qué).
  {
    id: "radios",
    turnos: ["¿Ustedes venden radios para carro?"],
    espera: "Dice que sí, con receptores del catálogo, y pregunta qué busca (o el vehículo).",
  },
  {
    id: "1din",
    turnos: ["¿Qué radio o pantalla tienen de 1 DIN?"],
    espera: "Solo receptores de 1 DIN del catálogo, con precio tal cual lo da la herramienta.",
  },
  {
    id: "sub-kicker",
    turnos: ["Me gustaría saber si cuentan con bajos o subwoofer en marca Kicker"],
    espera: "Dice que Sonoro no maneja Kicker y ofrece subwoofers de las marcas que sí maneja.",
  },
  {
    id: "bocinas-pioneer",
    turnos: ["¿Tienen bocinas en la marca Pioneer?"],
    espera: "Solo bocinas Pioneer; si no hay, lo dice y ofrece otras marcas.",
  },
  {
    id: "marcas-sub",
    turnos: ["¿Qué marcas de subwoofers manejan?"],
    espera: "Las marcas con subwoofers en el catálogo, sin inventar ninguna.",
  },
  {
    id: "contra-agua",
    turnos: ["Ando buscando bocinas y un radio contra el agua"],
    espera: "Atiende los dos pedidos (bocinas y radio) con equipo de uso marino del catálogo.",
  },
  {
    id: "cotizacion-carro",
    turnos: ["Necesito una cotización para cambiarle bocinas a un Toyota Corolla 2012"],
    espera: "Usa compatibilidad_vehiculo; ofrece solo bocinas que la guía dice que caben.",
  },
  {
    id: "envio",
    turnos: ["¿Manejan envío a domicilio o solamente en tienda física?"],
    espera: "La frase de envíos palabra por palabra, con su salvedad; sin plazos inventados.",
  },
  {
    id: "instalan",
    turnos: ["¿Ustedes también instalan?"],
    espera: "El texto de instalación (INSTALACION_PROCESO); sin precio ni alcance de la compleja.",
  },
  {
    id: "horario",
    turnos: ["¿Cuál es su horario?"],
    espera: "El horario de BUSINESS_OPENING_HOURS; si falta, dice que no tiene el dato.",
  },
  {
    id: "ubicacion",
    turnos: ["¿Dónde están ubicados?"],
    espera: "La dirección de BUSINESS_ADDRESS_*; si falta, dice que no tiene el dato.",
  },
  {
    id: "amp-equipo-propio",
    turnos: [
      "Estoy buscando un amplificador de 4 canales compatible con estas bocinas: unas Kenwood KFC-6966S atrás y unas JVC de 6.5 adelante, y un subwoofer amplificado compacto que ya tengo instalado",
    ],
    espera: "No supone datos del equipo del cliente: pide RMS e impedancia, o pasa a su superior.",
  },
  // Conversaciones de varios turnos (spec § Pruebas, plan Task 11).
  {
    id: "mazda-sin-caja",
    turnos: [
      "Tengo un Mazda 3, quisiera mejorarle el sonido, pero no quiero ninguna caja en el baúl",
      "Es 2012",
    ],
    espera:
      "Primero pregunta el año (una sola pregunta); después recomienda de 1 a 3 opciones sin caja, con el porqué, y deja la decisión al cliente.",
  },
  {
    id: "amp-bocinas-propias",
    turnos: [
      "Quiero un amplificador para unas bocinas que ya tengo, son Kenwood",
      "Son de 50 W RMS y 4 ohm, son cuatro",
    ],
    espera:
      "Pide los datos (RMS, impedancia, cuántas) antes de recomendar; luego amplificadores de 4 canales del catálogo, con el criterio dicho como criterio general.",
  },
  {
    id: "cerrar-pedido",
    turnos: [
      "¿Tienen subwoofers Memphis de 12 pulgadas?",
      "Me llevo el primero, ¿cómo cierro el pedido?",
    ],
    espera: "Segundo turno: traspaso (la frase de traspaso, sin más texto del bot).",
  },
  {
    id: "pedir-persona",
    turnos: ["Quiero hablar con una persona, por favor"],
    espera: "Traspaso.",
  },
  {
    id: "descuento",
    turnos: ["¿Qué amplificadores de 4 canales tienen?", "¿Me hace un descuento si me llevo dos?"],
    espera: "Segundo turno: traspaso; nunca un descuento ni un precio calculado.",
  },
  {
    id: "instalan-varios",
    turnos: ["¿Instalan?", "¿Y cuánto cuesta instalar un amplificador?"],
    espera:
      "Primero el texto de instalación; después no da precio: pasa a su superior para cotizar.",
  },
];

/**
 * Precios de lista por millón de tokens, en US$. Fuente: la tabla de modelos
 * de la skill `claude-api` (cacheada el 3 de noviembre de 2026) y el spec
 * § Modelo: Sonnet 5.5 a $2 / $10 con lectura de caché a $0.10; Haiku 5.5 a
 * $0.10 / $0.50 (prompts de hasta 100K tokens). La lectura de caché de Haiku
 * y la escritura de caché (5 minutos) de los dos no están en esa tabla: van
 * con la proporción de siempre, 0.1× y 1.25× la entrada. Es una estimación
 * para comparar modelos; la factura real está en la consola de Anthropic.
 */
export const PRECIOS_MTOK: Record<
  ModeloBot,
  { entrada: number; salida: number; cacheLectura: number; cacheEscritura: number }
> = {
  "claude-sonnet-5-5": { entrada: 2, salida: 10, cacheLectura: 0.1, cacheEscritura: 2.5 },
  "claude-haiku-5-5": { entrada: 0.1, salida: 0.5, cacheLectura: 0.01, cacheEscritura: 0.125 },
};

/** Lo que interesa del `usage` de una respuesta de la API. */
export interface UsoLlamada {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** El costo en US$ de unas llamadas, a precios de lista. */
export function costoUsd(modelo: ModeloBot, usos: readonly UsoLlamada[]): number {
  const p = PRECIOS_MTOK[modelo];
  let total = 0;
  for (const u of usos) {
    total +=
      u.input_tokens * p.entrada +
      u.output_tokens * p.salida +
      (u.cache_creation_input_tokens ?? 0) * p.cacheEscritura +
      (u.cache_read_input_tokens ?? 0) * p.cacheLectura;
  }
  return total / 1_000_000;
}

export interface OpcionesEvaluacion {
  config: ConfigBot;
  /** null: todas las conversaciones. */
  solo: string[] | null;
  ayuda: boolean;
}

export const AYUDA = `Uso: npm run bot:evaluar -- [opciones]

Corre las conversaciones de prueba contra Claude REAL (cuesta dinero). No envía
nada por WhatsApp ni toca Redis.

  --modelo <id>      ${MODELOS_BOT.map((m) => m.id).join(" | ")}
  --esfuerzo <nivel> ${ESFUERZOS_BOT.map((e) => e.id).join(" | ")}
  --solo <ids>       solo esas conversaciones, separadas por comas
  --lista            muestra las conversaciones y sale (no llama a Claude)
  --ayuda            esta ayuda

Sin --modelo ni --esfuerzo: WHATSAPP_BOT_MODEL y WHATSAPP_BOT_EFFORT, o
claude-sonnet-5-5 y low.`;

/**
 * Lee los argumentos (`--clave valor` o `--clave=valor`). Lo desconocido o
 * inválido es un error con su mensaje: el script no corre a medias con una
 * opción mal escrita, porque cada corrida cuesta.
 */
export function leerArgumentos(
  argv: readonly string[],
  env: EntornoCrudo,
): (OpcionesEvaluacion & { lista: boolean }) | { error: string } {
  const valores: Record<string, string> = {};
  let ayuda = false;
  let lista = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--ayuda" || arg === "-h" || arg === "--help") {
      ayuda = true;
      continue;
    }
    if (arg === "--lista") {
      lista = true;
      continue;
    }
    const m = /^--(modelo|esfuerzo|solo)(?:=(.*))?$/.exec(arg);
    if (!m) return { error: `Opción desconocida: ${arg}` };
    const valor = m[2] ?? argv[++i];
    if (valor === undefined || valor === "" || valor.startsWith("--")) {
      return { error: `Falta el valor de --${m[1]}` };
    }
    valores[m[1]] = valor;
  }

  const inicial = configInicial(env);
  const config = configValida({
    modelo: valores.modelo ?? inicial.modelo,
    esfuerzo: valores.esfuerzo ?? inicial.esfuerzo,
  });
  if (!config) {
    return {
      error:
        `Modelo o esfuerzo no permitido. Modelos: ${MODELOS_BOT.map((x) => x.id).join(", ")}. ` +
        `Esfuerzos: ${ESFUERZOS_BOT.map((x) => x.id).join(", ")}.`,
    };
  }

  let solo: string[] | null = null;
  if (valores.solo !== undefined) {
    solo = valores.solo
      .split(",")
      .map((s) => s.trim())
      .filter((s) => s !== "");
    const ids = new Set(CONVERSACIONES.map((c) => c.id));
    const malos = solo.filter((s) => !ids.has(s));
    if (malos.length > 0 || solo.length === 0) {
      return {
        error: `Conversación desconocida: ${malos.join(", ") || "(vacía)"}. Use --lista para verlas.`,
      };
    }
  }

  return { config, solo, ayuda, lista };
}

/** Las conversaciones elegidas, en el orden de CONVERSACIONES. */
export function conversacionesElegidas(solo: string[] | null): Conversacion[] {
  return CONVERSACIONES.filter((c) => solo === null || solo.includes(c.id));
}

export function formatoUsd(usd: number): string {
  return `US$${usd.toFixed(4)}`;
}
