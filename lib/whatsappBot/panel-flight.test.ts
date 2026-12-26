// El número completo de un cliente no puede llegar al HTML de /admin/bot. React
// Flight (el payload que Next incrusta en la página) conserva props, keys y
// los argumentos ligados con `.bind` de una acción: un `key={numero}` filtraba
// todos los números aunque en pantalla se vieran enmascarados. Esta prueba
// serializa la lista de chats DE VERDAD (components/bot/ListaChats.ts) con
// Flight, en un proceso con la condición `react-server`, y busca dígitos.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { idDeChat } from "./vistaPanel.ts";

const FIXTURE = fileURLToPath(new URL("./panel-flight.fixture.ts", import.meta.url));

function serializar(modo?: string): string {
  return execFileSync(
    process.execPath,
    ["--conditions=react-server", "--no-warnings", FIXTURE, ...(modo ? [modo] : [])],
    { encoding: "utf8", env: { ...process.env, NODE_ENV: "production" } },
  );
}

// Ocho dígitos o más, aunque vengan partidos por espacios o guiones.
const TELEFONO = /\d(?:[\s-]?\d){7,}/;

test("control: una key con el número completo sí aparece en el payload", () => {
  assert.match(serializar("control"), TELEFONO);
});

test("la lista de chats serializada no trae ningún número completo", () => {
  const payload = serializar();
  assert.doesNotMatch(payload, TELEFONO);
  // Sí trae lo que debe: los enmascarados y los ids opacos ligados a la acción.
  assert.ok(payload.includes("+502 •••• 1234"));
  assert.ok(payload.includes("•••• 4567"));
  assert.ok(payload.includes(idDeChat("50252951234", "contrasena-del-bot-larga")));
  assert.ok(payload.includes("Devolver al bot"));
  assert.ok(payload.includes("Respuesta que no se envió"));
  assert.ok(payload.includes("Le llamamos mañana al"));
});
