// Configuración del bot de WhatsApp: modelos permitidos, lectura del entorno y
// comparación de números. Puro: no toca la red ni el disco.

export type ModeloBot = "claude-sonnet-5-5" | "claude-haiku-5-5";
export type EsfuerzoBot = "low" | "medium" | "high";

export interface ConfigBot {
  modelo: ModeloBot;
  esfuerzo: EsfuerzoBot;
}

export const MODELOS_BOT: readonly { id: ModeloBot; nombre: string }[] = [
  { id: "claude-sonnet-5-5", nombre: "Sonnet 5.5" },
  { id: "claude-haiku-5-5", nombre: "Haiku 5.5" },
];

export const ESFUERZOS_BOT: readonly { id: EsfuerzoBot; nombre: string }[] = [
  { id: "low", nombre: "Bajo" },
  { id: "medium", nombre: "Medio" },
  { id: "high", nombre: "Alto" },
];

// Lo que acepta de un NodeJS.ProcessEnv sin exigir NODE_ENV (las pruebas pasan objetos sueltos).
export type EntornoCrudo = Record<string, string | undefined>;

const CONFIG_DEFECTO: ConfigBot = { modelo: "claude-sonnet-5-5", esfuerzo: "low" };

function esModelo(v: unknown): v is ModeloBot {
  return MODELOS_BOT.some((m) => m.id === v);
}

function esEsfuerzo(v: unknown): v is EsfuerzoBot {
  return ESFUERZOS_BOT.some((e) => e.id === v);
}

/** La configuración si el modelo y el esfuerzo están en la lista; si no, null. */
export function configValida(valor: unknown): ConfigBot | null {
  if (typeof valor !== "object" || valor === null) return null;
  const { modelo, esfuerzo } = valor as Record<string, unknown>;
  if (!esModelo(modelo) || !esEsfuerzo(esfuerzo)) return null;
  return { modelo, esfuerzo };
}

/** Lo que dicen las variables de entorno; lo inválido o ausente cae al defecto. */
export function configInicial(env: EntornoCrudo): ConfigBot {
  const modelo = env.WHATSAPP_BOT_MODEL;
  const esfuerzo = env.WHATSAPP_BOT_EFFORT;
  return {
    modelo: esModelo(modelo) ? modelo : CONFIG_DEFECTO.modelo,
    esfuerzo: esEsfuerzo(esfuerzo) ? esfuerzo : CONFIG_DEFECTO.esfuerzo,
  };
}

export function costoAproximado(config: ConfigBot): string {
  const base =
    config.modelo === "claude-haiku-5-5"
      ? "~US$0.001 por respuesta"
      : "~US$0.01–0.02 por respuesta";
  return config.esfuerzo === "high" ? `${base} (más con esfuerzo alto)` : base;
}

/** Deja solo los dígitos: «+502 5295-5555» y «50252955555» son el mismo número. */
export function soloDigitos(numero: string): string {
  return numero.replace(/\D/g, "");
}

/**
 * El identificador con que Meta nombra a un cliente cuando no comparte su
 * número (BSUID): país, punto y hasta 128 letras o dígitos. Un cliente con
 * nombre de usuario en WhatsApp puede llegar solo con él. Hay que usarlo
 * entero, tal cual. developers.facebook.com → «business-scoped-user-ids».
 */
export function esBsuid(id: string): boolean {
  return /^[A-Z]{2}\.(?:ENT\.)?[A-Za-z0-9]{1,128}$/.test(id);
}

export interface EntornoBot {
  habilitado: boolean;
  accessToken: string;
  phoneNumberId: string;
  appSecret: string;
  verifyToken: string;
  /** null = sin lista: el bot contesta a todos. */
  numerosPrueba: string[] | null;
}

/** null si falta cualquiera de las cuatro credenciales (vacía = ausente). */
export function leerEntornoBot(env: EntornoCrudo): EntornoBot | null {
  const accessToken = env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID;
  const appSecret = env.WHATSAPP_APP_SECRET;
  const verifyToken = env.WHATSAPP_VERIFY_TOKEN;
  if (!accessToken || !phoneNumberId || !appSecret || !verifyToken) return null;

  const numeros = (env.WHATSAPP_BOT_NUMEROS_PRUEBA ?? "")
    .split(",")
    .map(soloDigitos)
    .filter((n) => n !== "");

  return {
    habilitado: env.WHATSAPP_BOT_ENABLED === "true",
    accessToken,
    phoneNumberId,
    appSecret,
    verifyToken,
    numerosPrueba: numeros.length > 0 ? numeros : null,
  };
}

export function enListaDePrueba(numero: string, lista: string[] | null): boolean {
  if (lista === null) return true;
  // La lista es de números: quien llega sin número visible no está en ella.
  if (esBsuid(numero)) return false;
  return lista.includes(soloDigitos(numero));
}
