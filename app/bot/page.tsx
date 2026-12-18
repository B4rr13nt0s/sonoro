import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { FormularioConfig } from "@/components/bot/FormularioConfig";
import { ListaChats } from "@/components/bot/ListaChats.ts";
import { FormularioEntrada } from "@/components/privado/FormularioEntrada";
import { claseBoton, claseBotonInactivo } from "@/components/ui/boton.ts";
import { ACCESO_BOT, contrasenaDelAcceso, estadoDelAcceso } from "@/lib/accesoPrivado.ts";
import { crearAlmacenUpstash, hayConexionUpstash } from "@/lib/whatsappBot/almacen.ts";
import { configInicial, type ConfigBot } from "@/lib/whatsappBot/config.ts";
import { avisoDelPanel, filasDelPanel, type FilaChat } from "@/lib/whatsappBot/vistaPanel.ts";
import { metadataPagina } from "@/lib/seo/metadata.ts";

import { cambiarPausa, devolverAlBot, entrar, salir } from "./acciones.ts";

// Herramienta interna (docs/superpowers/specs/2026-12-17-bot-whatsapp-design.md
// § Página privada `/bot`): sin enlace en el sitio, noindex y fuera de robots.txt.
export const metadata: Metadata = metadataPagina({
  titulo: "Bot",
  descripcion: "Herramienta interna.",
  ruta: "/bot",
  noIndexar: true,
});

// Se arma en cada petición, nunca en el build: como /cotizador, el notFound()
// de abajo no puede quedar horneado si BOT_PASSWORD falta al compilar.
export const dynamic = "force-dynamic";

const ENCABEZADO = "px-6 pt-12 pb-8 sm:px-12 sm:pt-16 sm:pb-10";
const TITULO = "text-40 sm:text-48 font-semibold tracking-[-0.035em]";
const SECCION = "border-borde-tarjeta flex flex-col gap-6 border-t px-6 py-10 sm:px-12";
const TITULO_SECCION = "text-26 font-semibold tracking-[-0.02em]";

type Panel =
  | { tipo: "sin_almacen"; config: ConfigBot }
  | { tipo: "error"; config: ConfigBot }
  | { tipo: "listo"; filas: FilaChat[]; pausado: boolean; config: ConfigBot };

// Los chats salen de aquí ya como filas (`filasDelPanel`): sin el número
// completo. Todo lo que recibe un componente va al payload de React dentro del
// HTML —props, keys y argumentos ligados—, así que el número no pasa de esta
// función (lib/whatsappBot/panel-flight.test.ts).
async function leerPanel(secreto: string): Promise<Panel> {
  const porDefecto = configInicial(process.env);
  if (!hayConexionUpstash(process.env)) return { tipo: "sin_almacen", config: porDefecto };
  try {
    const almacen = crearAlmacenUpstash();
    const [chats, pausado, config] = await Promise.all([
      almacen.chatsConByron(),
      almacen.leerPausa(),
      almacen.leerConfig(),
    ]);
    const filas = filasDelPanel(chats, secreto, new Date());
    return { tipo: "listo", filas, pausado, config: config ?? porDefecto };
  } catch (error) {
    // Sin el número ni nada del chat: solo qué falló.
    const detalle = error instanceof Error ? error.name : "error desconocido";
    console.error(`[bot] /bot no pudo leer el almacén: ${detalle}`);
    return { tipo: "error", config: porDefecto };
  }
}

export default async function BotPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // El orden importa, como en /cotizador: (1) sin contraseña configurada la
  // ruta no existe; (2) sin sesión, solo el formulario y NADA del almacén;
  // (3) recién con sesión válida se leen los chats.
  const acceso = await estadoDelAcceso(ACCESO_BOT);
  if (acceso === "cerrada") notFound();

  if (acceso === "formulario") {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-8 px-6 py-16 sm:px-12">
        <h1 className={TITULO}>Bot</h1>
        <FormularioEntrada accion={entrar} />
      </div>
    );
  }

  const panel = await leerPanel(contrasenaDelAcceso(ACCESO_BOT)!);
  const aviso = avisoDelPanel((await searchParams).aviso);
  const listo = panel.tipo === "listo";
  const pausado = listo && panel.pausado;
  const pausar = cambiarPausa.bind(null, !pausado);

  return (
    <div className="flex flex-1 flex-col">
      <div className={`${ENCABEZADO} flex items-center justify-between gap-4`}>
        <h1 className={TITULO}>Bot</h1>
        <form action={salir}>
          <button type="submit" className="text-texto-secundario text-[14px]">
            Salir
          </button>
        </form>
      </div>

      {panel.tipo === "sin_almacen" ? (
        <p role="status" className="px-6 pb-8 text-[15px] sm:px-12">
          El almacén del bot no está configurado: faltan las variables de Upstash (KV_REST_API_URL y
          KV_REST_API_TOKEN). Sin él no hay chats que mostrar ni se puede pausar el bot o cambiar el
          modelo.
        </p>
      ) : panel.tipo === "error" ? (
        <p role="alert" className="px-6 pb-8 text-[15px] sm:px-12">
          No se pudo leer el almacén del bot. Vuelve a cargar la página en un momento.
        </p>
      ) : null}
      {aviso ? (
        <p role="alert" className="px-6 pb-8 text-[15px] sm:px-12">
          {aviso}
        </p>
      ) : null}

      <section className={SECCION} aria-labelledby="chats-con-byron">
        <h2 id="chats-con-byron" className={TITULO_SECCION}>
          Chats con Byron{listo ? ` (${panel.filas.length})` : ""}
        </h2>
        {listo ? (
          panel.filas.length === 0 ? (
            <p className="text-texto-secundario text-[15px]">
              Ningún chat está contigo: el bot los atiende todos.
            </p>
          ) : (
            <ListaChats filas={panel.filas} accion={devolverAlBot} />
          )
        ) : null}
      </section>

      <section className={SECCION} aria-labelledby="estado-del-bot">
        <h2 id="estado-del-bot" className={TITULO_SECCION}>
          Bot: {listo ? (pausado ? "pausado" : "encendido") : "sin almacén"}
        </h2>
        <p className="text-texto-secundario text-[15px]">
          {pausado
            ? "Ningún chat recibe respuesta del bot hasta que lo reanudes."
            : "Con el bot pausado ningún chat se contesta: todos quedan contigo."}
        </p>
        <form action={pausar} className="flex sm:max-w-[360px]">
          <button
            type="submit"
            disabled={!listo}
            className={listo ? claseBoton("principal") : claseBotonInactivo("principal")}
          >
            {pausado ? "Reanudar el bot" : "Pausar el bot en todos los chats"}
          </button>
        </form>
      </section>

      <section className={SECCION} aria-labelledby="modelo-del-bot">
        <h2 id="modelo-del-bot" className={TITULO_SECCION}>
          Modelo y esfuerzo
        </h2>
        <FormularioConfig inicial={panel.config} deshabilitado={!listo} />
      </section>
    </div>
  );
}
