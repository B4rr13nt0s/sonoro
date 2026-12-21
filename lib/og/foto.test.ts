import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import sharp from "sharp";

import { aJpeg, fotoParaOg } from "./foto.ts";

const URL_FOTO = "/fotos/productos/X_frontal.abc-1200.webp";

type Fondo = { r: number; g: number; b: number; alpha: number };
const GRIS: Fondo = { r: 120, g: 120, b: 120, alpha: 1 };

function lienzo(width: number, height: number, background: Fondo = GRIS) {
  return sharp({ create: { width, height, channels: 4, background } });
}

/** Un lector falso que siempre da estos bytes. */
function responde(cuerpo: Buffer) {
  return async () => cuerpo;
}

function bytesDe(uri: string): Buffer {
  return Buffer.from(uri.slice(uri.indexOf(",") + 1), "base64");
}

async function medidasDe(uri: string) {
  const { width, height } = await sharp(bytesDe(uri)).metadata();
  return { width, height };
}

/** Corre `accion` sin ensuciar la salida y devuelve también los avisos. */
async function conAvisos<T>(accion: () => Promise<T>) {
  const original = console.warn;
  const avisos: string[] = [];
  console.warn = (...args: unknown[]) => void avisos.push(args.join(" "));
  try {
    return { resultado: await accion(), avisos };
  } finally {
    console.warn = original;
  }
}

test("convierte un WebP en data URI JPG", async () => {
  const webp = await lienzo(800, 800).webp().toBuffer();
  const uri = await fotoParaOg(URL_FOTO, responde(webp));
  assert.ok(uri);
  assert.ok(uri.startsWith("data:image/jpeg;base64,"));
  assert.deepEqual(await medidasDe(uri), { width: 550, height: 550 });
});

test("una foto apaisada entra entera", async () => {
  const webp = await lienzo(1600, 800).webp().toBuffer();
  const uri = await fotoParaOg(URL_FOTO, responde(webp));
  assert.ok(uri);
  assert.deepEqual(await medidasDe(uri), { width: 550, height: 275 });
});

test("una foto chica no se agranda", async () => {
  const webp = await lienzo(200, 200).webp().toBuffer();
  const uri = await fotoParaOg(URL_FOTO, responde(webp));
  assert.ok(uri);
  assert.deepEqual(await medidasDe(uri), { width: 200, height: 200 });
});

test("la transparencia queda blanca", async () => {
  const png = await lienzo(100, 100, { r: 0, g: 0, b: 0, alpha: 0 }).png().toBuffer();
  const uri = await fotoParaOg(URL_FOTO, responde(png));
  assert.ok(uri);
  const { data } = await sharp(bytesDe(uri)).raw().toBuffer({ resolveWithObject: true });
  assert.ok(data[0] >= 250 && data[1] >= 250 && data[2] >= 250, `píxel ${[...data.slice(0, 3)]}`);
});

test("un archivo que no existe y bytes que no son imagen dan null y avisan", async () => {
  const casos: [string, ((url: string) => Promise<Buffer>) | undefined][] = [
    ["no existe", undefined], // el lector de verdad, contra public/
    ["no es imagen", responde(Buffer.from("<html>hola</html>"))],
  ];
  for (const [caso, leer] of casos) {
    const { resultado, avisos } = await conAvisos(() => fotoParaOg(URL_FOTO, leer));
    assert.equal(resultado, null, caso);
    assert.equal(avisos.length, 1, caso);
    assert.ok(avisos[0].includes(URL_FOTO), caso);
  }
});

test("lee del disco la foto de un producto del catálogo, con espacios en el sku", async () => {
  const catalogo = JSON.parse(readFileSync("data/catalog.json", "utf8")) as {
    imagenes: { url: string }[];
  }[];
  const url = catalogo.flatMap((p) => p.imagenes).find((i) => i.url.includes("%20"))?.url;
  assert.ok(url);
  assert.ok((await fotoParaOg(url))?.startsWith("data:image/jpeg;base64,"));
});

test("aJpeg entrega un JPG de 1200 × 630 que pesa poco", async () => {
  const png = await lienzo(1200, 630).png().toBuffer();
  const jpg = await aJpeg(new Uint8Array(png).buffer);
  assert.deepEqual([...jpg.slice(0, 2)], [0xff, 0xd8]);
  const { width, height } = await sharp(jpg).metadata();
  assert.deepEqual({ width, height }, { width: 1200, height: 630 });
  assert.ok(jpg.byteLength < 300_000, `${jpg.byteLength} bytes`);
});
