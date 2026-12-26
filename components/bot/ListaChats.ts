// La lista de chats que tiene Byron de /admin/bot. Recibe solo `FilaChat` (sin el
// número completo) y liga a «Devolver al bot» el id opaco del chat: lo que
// recibe este componente va al payload de React dentro del HTML, props y keys
// incluidas. lib/whatsappBot/panel-flight.test.ts lo serializa con Flight y
// comprueba que no aparezca ningún número.
//
// Sin JSX a propósito: así esa prueba lo importa tal cual con node, que no
// entiende .tsx. Componente de servidor; no importa nada de Next.
import { createElement as h, type ComponentProps } from "react";

import type { FilaChat } from "../../lib/whatsappBot/vistaPanel.ts";
import { claseBoton } from "../ui/boton.ts";

const DATO = "text-texto-terciario font-mono text-[11px] tracking-[0.14em] uppercase";

function Fila({ fila, accion }: { fila: FilaChat; accion: (id: string) => Promise<void> }) {
  return h(
    "li",
    {
      className:
        "border-borde-tarjeta flex flex-col gap-3 border-b py-5 lg:flex-row lg:items-center lg:gap-8",
    },
    h(
      "div",
      { className: "flex min-w-0 flex-1 flex-col gap-2" },
      h(
        "div",
        { className: "flex flex-wrap items-baseline gap-x-5 gap-y-1" },
        h("span", { className: "font-mono text-[14px]" }, fila.numero),
        h("span", { className: DATO }, `desde ${fila.desde}`),
        h("span", { className: "text-[14px]" }, fila.motivo ?? "Sin motivo"),
      ),
      fila.ultimo
        ? h("p", { className: "text-texto-secundario text-[14px] break-words" }, `«${fila.ultimo}»`)
        : null,
      fila.descartada
        ? h(
            "details",
            { className: "text-[14px]" },
            h("summary", { className: "cursor-pointer" }, "Respuesta que no se envió"),
            h(
              "p",
              { className: "text-texto-secundario mt-2 break-words whitespace-pre-line" },
              fila.descartada.texto,
            ),
            h(
              "p",
              { className: "mt-2 break-words whitespace-pre-line" },
              `Por qué: ${fila.descartada.porque}`,
            ),
          )
        : null,
    ),
    h(
      "form",
      {
        // Solo el id opaco va ligado a la acción: los argumentos ligados viajan en el payload.
        action: accion.bind(null, fila.id),
        className: "flex sm:max-w-[240px] lg:w-[200px]",
      } satisfies ComponentProps<"form">,
      h(
        "button",
        { type: "submit", className: claseBoton("secundario", "compacto") },
        "Devolver al bot",
      ),
    ),
  );
}

export function ListaChats({
  filas,
  accion,
}: {
  filas: readonly FilaChat[];
  accion: (id: string) => Promise<void>;
}) {
  return h(
    "ul",
    { className: "border-borde-tarjeta border-t" },
    filas.map((fila) => h(Fila, { key: fila.id, fila, accion })),
  );
}
