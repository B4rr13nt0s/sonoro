import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";

import { MIME_XLSX, jwtCuentaServicio, urlDescarga } from "./google.ts";

test("jwtCuentaServicio: claims y firma verificable", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const jwt = jwtCuentaServicio(
    { client_email: "x@y.iam.gserviceaccount.com", private_key: pem },
    1_000,
  );
  const [h, c, firma] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), {
    alg: "RS256",
    typ: "JWT",
  });
  assert.deepEqual(JSON.parse(Buffer.from(c, "base64url").toString()), {
    iss: "x@y.iam.gserviceaccount.com",
    scope: "https://www.googleapis.com/auth/drive.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: 1_000,
    exp: 4_600,
  });
  assert.ok(
    verify("RSA-SHA256", Buffer.from(`${h}.${c}`), publicKey, Buffer.from(firma, "base64url")),
  );
});

test("urlDescarga: hoja nativa se exporta a xlsx", () => {
  assert.equal(
    urlDescarga("ABC", "application/vnd.google-apps.spreadsheet"),
    `https://www.googleapis.com/drive/v3/files/ABC/export?mimeType=${encodeURIComponent(MIME_XLSX)}`,
  );
});

test("urlDescarga: un .xlsx subido a Drive se baja tal cual", () => {
  assert.equal(
    urlDescarga("ABC", MIME_XLSX),
    "https://www.googleapis.com/drive/v3/files/ABC?alt=media",
  );
});
