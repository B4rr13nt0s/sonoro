// Acceso a Google Drive para los procesos de publicar (docs/publicar-catalogo.md).
//
// Sin dependencias: el JWT de la cuenta de servicio se firma con node:crypto y
// las llamadas van con fetch. Lógica pura acá; la red vive en bajar-libro.ts.

import { createSign } from "node:crypto";

export const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MIME_HOJA_NATIVA = "application/vnd.google-apps.spreadsheet";
const DRIVE = "https://www.googleapis.com/drive/v3/files";

export type CuentaServicio = { client_email: string; private_key: string };

const b64url = (texto: string) => Buffer.from(texto).toString("base64url");

// JWT para el flujo «jwt-bearer» de Google: vale una hora y solo pide lectura
// de Drive.
export function jwtCuentaServicio(cuenta: CuentaServicio, ahoraSeg: number): string {
  const cabecera = b64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = b64url(
    JSON.stringify({
      iss: cuenta.client_email,
      scope: "https://www.googleapis.com/auth/drive.readonly",
      aud: "https://oauth2.googleapis.com/token",
      iat: ahoraSeg,
      exp: ahoraSeg + 3600,
    }),
  );
  const firma = createSign("RSA-SHA256")
    .update(`${cabecera}.${claims}`)
    .sign(cuenta.private_key)
    .toString("base64url");
  return `${cabecera}.${claims}.${firma}`;
}

// Una hoja nativa de Sheets se EXPORTA a xlsx (lo mismo que «Descargar →
// .xlsx»); un .xlsx subido a Drive tal cual se baja con alt=media.
export function urlDescarga(id: string, mimeType: string): string {
  return mimeType === MIME_HOJA_NATIVA
    ? `${DRIVE}/${id}/export?mimeType=${encodeURIComponent(MIME_XLSX)}`
    : `${DRIVE}/${id}?alt=media`;
}
