"use server";

// Acciones de la página privada /bot
// (docs/superpowers/specs/2026-12-17-bot-whatsapp-design.md § Página privada `/bot`).
// Una acción de servidor es un POST que cualquiera puede mandar: TODAS
// comprueban la sesión de /bot antes de leer o escribir nada, y lo que llega
// del formulario se valida aquí, no en la página.
import { refresh } from "next/cache";
import { redirect } from "next/navigation";

import {
  ACCESO_BOT,
  contrasenaDelAcceso,
  entrarPrivado,
  estadoDelAcceso,
  salirPrivado,
  type EstadoEntrada,
} from "@/lib/accesoPrivado.ts";
import {
  crearAlmacenUpstash,
  hayConexionUpstash,
  type Almacen,
} from "@/lib/whatsappBot/almacen.ts";
import { buscarNumeroDeChat, configDelFormulario, devolverChat } from "@/lib/whatsappBot/panel.ts";

export type EstadoConfig = { error: string | null; guardado: boolean };

async function haySesion(): Promise<boolean> {
  return (await estadoDelAcceso(ACCESO_BOT)) === "abierta";
}

/** Un almacén por acción (los tokens de candado viven en la instancia); null sin Upstash. */
function almacenDelBot(): Almacen | null {
  return hayConexionUpstash(process.env) ? crearAlmacenUpstash() : null;
}

export async function entrar(_estado: EstadoEntrada, datos: FormData): Promise<EstadoEntrada> {
  const intento = datos.get("contrasena");
  if (!(await entrarPrivado(ACCESO_BOT, typeof intento === "string" ? intento : ""))) {
    return { error: "Contraseña incorrecta." };
  }
  redirect("/bot");
}

export async function salir(): Promise<void> {
  await salirPrivado(ACCESO_BOT);
  redirect("/bot");
}

/**
 * «Devolver al bot». `chat` es el id opaco del chat (`idDeChat`), no el número:
 * el número nunca viaja al navegador. Solo vale para un chat que hoy tiene
 * Byron; cualquier otro id no hace nada. No le envía nada al cliente.
 */
export async function devolverAlBot(chat: string): Promise<void> {
  if (!(await haySesion())) return;
  const secreto = contrasenaDelAcceso(ACCESO_BOT);
  const almacen = almacenDelBot();
  if (secreto === null || almacen === null || typeof chat !== "string") return;

  const numeros = (await almacen.chatsConByron()).map((c) => c.numero);
  const numero = buscarNumeroDeChat(numeros, chat, secreto);
  // devolverChat valida el número (solo dígitos) y relee el dueño con el
  // candado de escritura tomado: si mientras tanto dejó de ser de Byron, no toca nada.
  if (numero !== null) await devolverChat(almacen, numero, new Date());
  refresh();
}

/** El interruptor de emergencia: con el bot pausado, ningún chat se contesta. */
export async function cambiarPausa(pausado: boolean): Promise<void> {
  if (!(await haySesion())) return;
  const almacen = almacenDelBot();
  if (almacen === null || typeof pausado !== "boolean") return;
  await almacen.ponerPausa(pausado);
  refresh();
}

/** Modelo y esfuerzo para las próximas respuestas. Lo que no está en la lista no se guarda. */
export async function cambiarConfig(datos: FormData): Promise<EstadoConfig> {
  if (!(await haySesion())) return { error: "La sesión venció: vuelve a entrar.", guardado: false };
  const config = datos instanceof FormData ? configDelFormulario(datos) : null;
  if (config === null) {
    return { error: "Ese modelo o ese esfuerzo no está permitido: no se guardó.", guardado: false };
  }
  const almacen = almacenDelBot();
  if (almacen === null) {
    return { error: "El almacén del bot no está configurado: no se guardó.", guardado: false };
  }
  await almacen.guardarConfig(config);
  refresh();
  return { error: null, guardado: true };
}
