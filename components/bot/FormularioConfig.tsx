"use client";

// Modelo y esfuerzo del bot en /bot (spec § Página privada `/bot`). El costo
// aproximado de abajo sigue a lo marcado, antes de guardar, para decidir con
// el número a la vista. La validación de verdad la hace la acción
// (`configValida`); aquí solo se ofrecen los valores de la lista.
import { useActionState, useState } from "react";

import { cambiarConfig, type EstadoConfig } from "@/app/bot/acciones.ts";
import { claseBoton, claseBotonInactivo } from "@/components/ui/boton.ts";
import {
  ESFUERZOS_BOT,
  MODELOS_BOT,
  costoAproximado,
  type ConfigBot,
  type EsfuerzoBot,
  type ModeloBot,
} from "@/lib/whatsappBot/config.ts";

const ESTADO_INICIAL: EstadoConfig = { error: null, guardado: false };

const LEYENDA = "text-texto-terciario mb-3 font-mono text-[11px] tracking-[0.14em] uppercase";
const RADIO = "accent-negro h-5 w-5 cursor-pointer disabled:cursor-default";

export function FormularioConfig({
  inicial,
  deshabilitado,
}: {
  inicial: ConfigBot;
  deshabilitado: boolean;
}) {
  const [modelo, setModelo] = useState<ModeloBot>(inicial.modelo);
  const [esfuerzo, setEsfuerzo] = useState<EsfuerzoBot>(inicial.esfuerzo);
  const [estado, accion, pendiente] = useActionState(
    (_previo: EstadoConfig, datos: FormData) => cambiarConfig(datos),
    ESTADO_INICIAL,
  );
  const cambio = modelo !== inicial.modelo || esfuerzo !== inicial.esfuerzo;
  const inactivo = deshabilitado || pendiente || !cambio;

  return (
    <form action={accion} className="flex flex-col gap-6">
      <fieldset disabled={deshabilitado}>
        <legend className={LEYENDA}>Modelo</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          {MODELOS_BOT.map((m) => (
            <label key={m.id} className="flex cursor-pointer items-center gap-3 text-[15px]">
              <input
                type="radio"
                name="modelo"
                value={m.id}
                checked={modelo === m.id}
                onChange={() => setModelo(m.id)}
                className={RADIO}
              />
              <span>{m.nombre}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset disabled={deshabilitado}>
        <legend className={LEYENDA}>Esfuerzo</legend>
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          {ESFUERZOS_BOT.map((e) => (
            <label key={e.id} className="flex cursor-pointer items-center gap-3 text-[15px]">
              <input
                type="radio"
                name="esfuerzo"
                value={e.id}
                checked={esfuerzo === e.id}
                onChange={() => setEsfuerzo(e.id)}
                className={RADIO}
              />
              <span>{e.nombre}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <p className="text-texto-secundario text-[14px]">{costoAproximado({ modelo, esfuerzo })}</p>
      <p className="text-texto-secundario text-[13px]">
        Rige desde la siguiente respuesta del bot, en todos los chats.
      </p>
      {estado.error ? (
        <p role="alert" className="text-[14px]">
          {estado.error}
        </p>
      ) : estado.guardado && !cambio ? (
        <p role="status" className="text-[14px]">
          Guardado.
        </p>
      ) : null}
      <div className="flex sm:max-w-[240px]">
        <button
          type="submit"
          disabled={inactivo}
          className={inactivo ? claseBotonInactivo("principal") : claseBoton("principal")}
        >
          Guardar
        </button>
      </div>
    </form>
  );
}
