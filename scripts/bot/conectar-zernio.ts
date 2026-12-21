// Conecta el webhook de Zernio con el bot (CLAUDE.md § Bot de WhatsApp,
// «Conectar el número»).
//
//   npm run bot:conectar              solo revisa: cuenta y retención cero
//   npm run bot:conectar -- --crear   además registra el webhook
//
// Lee ZERNIO_API_KEY de .env.local y deja ahí ZERNIO_ACCOUNT_ID y
// ZERNIO_WEBHOOK_SECRET, para copiarlas a Vercel. Nunca imprime la clave ni el
// secreto. Se puede repetir: si el webhook ya existe, lee su secreto y no crea
// otro.
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const RUTA_ENV = process.env.RUTA_ENV_PRUEBA ?? path.join(RAIZ, ".env.local");
const API = "https://api.zernio.com/v2";
// Sin www: www redirige y una redirección pierde el POST.
const URL_WEBHOOK = "https://sonoro.gt/api/whatsapp/webhook";
const EVENTOS = ["message.received", "message.sent"];

type Cuenta = { id: string; profileId: string; username: string; status: string };
type Webhook = {
  id: string;
  url: string;
  isActive: boolean;
  payloadVersion: number;
  events: string[];
  accountIds: string[];
};

async function pedir<T>(ruta: string, cuerpo?: unknown): Promise<T> {
  const respuesta = await fetch(`${API}${ruta}`, {
    method: cuerpo ? "POST" : "GET",
    headers: {
      Authorization: `Bearer ${process.env.ZERNIO_API_KEY}`,
      ...(cuerpo ? { "Content-Type": "application/json", "Idempotency-Key": randomUUID() } : {}),
    },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const datos = await respuesta.json().catch(() => null);
  if (!respuesta.ok) {
    const error = datos?.error;
    throw new Error(
      `Zernio respondió ${respuesta.status} en ${ruta}: ${error?.code ?? "sin código"} ${error?.message ?? ""}`,
    );
  }
  return datos as T;
}

function guardarEnEnv(valores: Record<string, string>) {
  let texto = readFileSync(RUTA_ENV, "utf8");
  for (const [nombre, valor] of Object.entries(valores)) {
    const linea = `${nombre}=${valor}`;
    const existente = new RegExp(`^${nombre}=.*$`, "m");
    texto = existente.test(texto)
      ? texto.replace(existente, () => linea)
      : `${texto.replace(/\n*$/, "\n")}${linea}\n`;
  }
  writeFileSync(RUTA_ENV, texto);
}

async function conectar() {
  if (!process.env.ZERNIO_API_KEY) throw new Error("Falta ZERNIO_API_KEY en .env.local.");

  const { data: cuentas } = await pedir<{ data: Cuenta[] }>("/accounts?platform=whatsapp");
  if (cuentas.length !== 1) {
    throw new Error(`Se esperaba una cuenta de WhatsApp y hay ${cuentas.length}.`);
  }
  const cuenta = cuentas[0];
  console.log(`Cuenta: ${cuenta.username} · ${cuenta.status} · accountId ${cuenta.id}`);
  if (!cuenta.username.replace(/\D/g, "").endsWith("52955555")) {
    throw new Error("La cuenta conectada no es la del 5295-5555.");
  }
  if (cuenta.status !== "connected") throw new Error("La cuenta no está conectada.");

  const retencion = await pedir<{ mode: string; profileIds: string[] }>("/content-retention");
  const cero = retencion.mode === "none" || retencion.profileIds.includes(cuenta.profileId);
  console.log(`Retención cero: ${cero ? "activada" : "APAGADA"}`);
  if (!cero) throw new Error("Activa la retención cero en Settings → Content retention.");

  const { data: webhooks } = await pedir<{ data: Webhook[] }>("/webhooks?limit=100");
  const existente = webhooks.find((w) => w.url === URL_WEBHOOK);
  if (existente) {
    const sirve =
      existente.isActive &&
      existente.payloadVersion === 2 &&
      EVENTOS.every((e) => existente.events.includes(e)) &&
      (existente.accountIds.length === 0 || existente.accountIds.includes(cuenta.id));
    if (!sirve) {
      throw new Error(
        `El webhook ${existente.id} ya existe pero no sirve (apagado, v1 o de otra cuenta): bórralo en Zernio y repite.`,
      );
    }
  }
  if (!process.argv.includes("--crear")) {
    console.log(existente ? "Webhook: ya existe." : "Webhook: falta. Se crea con --crear.");
    return;
  }

  const secreto = existente
    ? (await pedir<{ secret: string | null }>(`/webhooks/${existente.id}/credentials`)).secret
    : (
        await pedir<{ secret: string }>("/webhooks", {
          name: "Bot de Sonoro",
          url: URL_WEBHOOK,
          events: EVENTOS,
          accountIds: [cuenta.id],
        })
      ).secret;
  if (!secreto?.startsWith("whsec_")) throw new Error("Zernio no devolvió un secreto whsec_.");
  guardarEnEnv({ ZERNIO_ACCOUNT_ID: cuenta.id, ZERNIO_WEBHOOK_SECRET: secreto });
  console.log(`Webhook: ${existente ? "ya existía" : "creado"}.`);
  console.log("ZERNIO_ACCOUNT_ID y ZERNIO_WEBHOOK_SECRET quedaron en .env.local.");
}

conectar().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
