import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { EntradaAdmin, MarcoAdmin } from "@/components/admin/MarcoAdmin";
import { FormularioConfig } from "@/components/bot/FormularioConfig";
import { ListaChats } from "@/components/bot/ListaChats.ts";
import { claseBoton, claseBotonInactivo } from "@/components/ui/boton.ts";
import { contrasenaAdmin, estadoDelAcceso } from "@/lib/admin/acceso.ts";
import { WHATSAPP_NUMBER } from "@/lib/whatsapp/config.ts";
import { crearAlmacenUpstash, hayConexionUpstash } from "@/lib/whatsappBot/almacen.ts";
import { configInicial, leerEntornoBot, type ConfigBot } from "@/lib/whatsappBot/config.ts";
import {
  avisoDelPanel,
  filasDelPanel,
  situacionDelBot,
  TEXTO_SITUACION,
  textoSinChats,
  tituloChats,
  type FilaChat,
} from "@/lib/whatsappBot/vistaPanel.ts";
import { metadataPagina } from "@/lib/seo/metadata.ts";

import { cambiarPausa, devolverAlBot } from "./acciones.ts";

// Herramienta interna (docs/superpowers/specs/2026-12-17-bot-whatsapp-design.md
// § Página privada `/bot`): sin enlace en el sitio, noindex y fuera de robots.txt.
export const metadata: Metadata = metadataPagina({
  titulo: "Bot",
  descripcion: "Herramienta interna.",
  ruta: "/admin/bot",
  noIndexar: true,
});

// Se arma en cada petición, nunca en el build: como el cotizador, el
// notFound() de abajo no puede quedar horneado si ADMIN_PASSWORD falta al compilar.
export const dynamic = "force-dynamic";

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
    console.error(`[bot] /admin/bot no pudo leer el almacén: ${detalle}`);
    return { tipo: "error", config: porDefecto };
  }
}

export default async function BotPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  // El orden importa, como en el cotizador: (1) sin contraseña configurada la
  // ruta no existe; (2) sin sesión, solo el formulario y NADA del almacén;
  // (3) recién con sesión válida se leen los chats.
  const acceso = await estadoDelAcceso();
  if (acceso === "cerrada") notFound();

  if (acceso === "formulario") return <EntradaAdmin pestana="bot" />;

  const panel = await leerPanel(contrasenaAdmin()!);
  const aviso = avisoDelPanel((await searchParams).aviso);
  const listo = panel.tipo === "listo";
  const pausado = listo && panel.pausado;
  const situacion = situacionDelBot(leerEntornoBot(process.env), {
    almacen: listo,
    claude: Boolean(process.env.ANTHROPIC_API_KEY?.trim()),
    pausado,
  });
  const pausar = cambiarPausa.bind(null, !pausado);

  return (
    <MarcoAdmin pestana="bot">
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

      <section className={SECCION} aria-labelledby="chats-del-numero">
        <h2 id="chats-del-numero" className={TITULO_SECCION}>
          {tituloChats(WHATSAPP_NUMBER)}
          {listo ? ` (${panel.filas.length})` : ""}
        </h2>
        {listo ? (
          panel.filas.length === 0 ? (
            <p className="text-texto-secundario text-[15px]">{textoSinChats(situacion)}</p>
          ) : (
            <ListaChats filas={panel.filas} accion={devolverAlBot} />
          )
        ) : null}
      </section>

      <section className={SECCION} aria-labelledby="estado-del-bot">
        <h2 id="estado-del-bot" className={TITULO_SECCION}>
          Bot: {TEXTO_SITUACION[situacion].titulo}
        </h2>
        <p className="text-texto-secundario text-[15px]">{TEXTO_SITUACION[situacion].detalle}</p>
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
    </MarcoAdmin>
  );
}
