// Lo usa panel-flight.test.ts en un proceso aparte (`--conditions=react-server`,
// NODE_ENV=production): serializa con React Flight —lo que Next mete en el HTML
// de /admin/bot— la lista de chats con números falsos, e imprime el resultado.
//
// `control`: un <li> con el número COMPLETO como `key`, para comprobar que la
// prueba detecta la fuga (Flight conserva la key en el payload).
import { createRequire } from "node:module";
import { Writable } from "node:stream";

import { ListaChats } from "../../components/bot/ListaChats.ts";
import type { ChatConByron } from "./almacen.ts";
import { filasDelPanel } from "./vistaPanel.ts";

const require = createRequire(import.meta.url);
const React = require("react") as typeof import("react");
const flight = require("next/dist/compiled/react-server-dom-webpack/server.node.js");

const AHORA = new Date("2026-12-18T16:42:00Z");
const SECRETO = "contrasena-del-bot-larga";

function chat(numero: string, motivo: string, texto: string): ChatConByron {
  return {
    numero,
    estado: {
      dueno: "byron",
      motivo,
      desde: AHORA.getTime() - 60_000,
      dia: "2026-12-18",
      respuestasHoy: 3,
      precios: { productos: [], otros: [] },
    },
    ultimo: { autor: "cliente", texto, ts: AHORA.getTime() - 30_000 },
  };
}

const CHATS = [
  chat("50252951234", "Pidió hablar con una persona", "¿me pueden hacer precio por los dos?"),
  chat("50298769876", "Pedido del carrito SNR-A7K2M", "mi número es 5555-4444, llámenme"),
  chat("15551234567", "Mandó un audio", "[audio]"),
];
CHATS[0].estado.descartada = {
  texto: "Le llamamos mañana al 5555-4444",
  porque: "«mañana»: No prometa fechas.",
};

// Una acción de servidor de verdad (referencia registrada), como devolverAlBot.
async function devolver(id: string): Promise<void> {
  void id;
}
flight.registerServerReference(devolver, "id-de-prueba", "devolverAlBot");

const arbol =
  process.argv[2] === "control"
    ? React.createElement("ul", null, React.createElement("li", { key: CHATS[0].numero }, "x"))
    : React.createElement(ListaChats, {
        filas: filasDelPanel(CHATS, SECRETO, AHORA),
        accion: devolver,
      });

let salida = "";
flight.renderToPipeableStream(arbol, {}).pipe(
  new Writable({
    write(trozo, _codificacion, listo) {
      salida += trozo;
      listo();
    },
    final(listo) {
      process.stdout.write(salida);
      listo();
    },
  }),
);
