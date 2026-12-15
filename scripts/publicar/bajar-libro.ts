// Baja un libro de Google Sheets como .xlsx a data/source/ — el paso que
// reemplaza «Descargar → .xlsx» en los procesos de publicar
// (.github/workflows/publicar-*.yml, docs/publicar-catalogo.md).
//
//   tsx scripts/publicar/bajar-libro.ts catalogo|vehiculos
//
// Lee GOOGLE_SERVICE_ACCOUNT_JSON y SHEET_ID_CATALOGO / SHEET_ID_VEHICULOS.
// Ningún mensaje imprime la clave ni el token.

import { writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { jwtCuentaServicio, urlDescarga, type CuentaServicio } from "./google.ts";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const LIBROS = {
  catalogo: "SHEET_ID_CATALOGO",
  vehiculos: "SHEET_ID_VEHICULOS",
} as const;

function salir(mensaje: string): never {
  console.error(`✘ ${mensaje}`);
  process.exit(1);
}

function secreto(nombre: string): string {
  const valor = process.env[nombre]?.trim();
  if (!valor) salir(`Falta el secreto ${nombre} en GitHub (docs/publicar-catalogo.md).`);
  return valor;
}

async function pedir(url: string, init: RequestInit = {}): Promise<Response> {
  const respuesta = await fetch(url, init);
  if (respuesta.status === 403 || respuesta.status === 404) {
    salir(
      "La cuenta de servicio no tiene acceso al libro: compártelo con su correo como lector " +
        `(Drive respondió ${respuesta.status}).`,
    );
  }
  if (!respuesta.ok) salir(`Google respondió ${respuesta.status} a ${new URL(url).pathname}.`);
  return respuesta;
}

async function main() {
  const libro = process.argv[2];
  if (libro !== "catalogo" && libro !== "vehiculos") {
    salir("Uso: tsx scripts/publicar/bajar-libro.ts catalogo|vehiculos");
  }
  const id = secreto(LIBROS[libro]);
  let cuenta: CuentaServicio;
  try {
    cuenta = JSON.parse(secreto("GOOGLE_SERVICE_ACCOUNT_JSON")) as CuentaServicio;
  } catch {
    salir("GOOGLE_SERVICE_ACCOUNT_JSON no es un JSON válido: pega la clave completa.");
  }
  if (!cuenta.client_email || !cuenta.private_key) {
    salir("GOOGLE_SERVICE_ACCOUNT_JSON no trae client_email y private_key.");
  }

  const token = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion: jwtCuentaServicio(cuenta, Math.floor(Date.now() / 1000)),
    }),
  });
  if (!token.ok) salir(`Google rechazó la cuenta de servicio (${token.status}).`);
  const { access_token } = (await token.json()) as { access_token: string };
  const auth = { Authorization: `Bearer ${access_token}` };

  const meta = (await (
    await pedir(`https://www.googleapis.com/drive/v3/files/${id}?fields=mimeType,name`, {
      headers: auth,
    })
  ).json()) as { mimeType: string; name: string };

  const bytes = Buffer.from(
    await (await pedir(urlDescarga(id, meta.mimeType), { headers: auth })).arrayBuffer(),
  );
  // Un .xlsx es un zip: empieza con «PK».
  if (bytes.subarray(0, 2).toString("latin1") !== "PK") {
    salir(`Lo que bajó de Drive no es un .xlsx (${meta.name}, ${meta.mimeType}).`);
  }

  const destino = path.join(RAIZ, "data", "source", `${libro}.xlsx`);
  writeFileSync(destino, bytes);
  console.log(
    `✔ ${meta.name} → ${path.relative(RAIZ, destino)} (${Math.round(bytes.length / 1024)} KB)`,
  );
}

// tsx compila a CJS en este proyecto: sin await de nivel superior.
main().catch((error: unknown) => salir(`No se pudo bajar el libro: ${(error as Error).message}`));
