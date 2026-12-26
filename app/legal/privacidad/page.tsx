import type { Metadata } from "next";

import { LegalPage } from "@/components/legal/LegalPage";
import { metadataPagina } from "@/lib/seo/metadata.ts";

const TITULO = "Aviso de privacidad";
const DESCRIPCION = "Qué información recopila Sonoro al usar el carrito y pedir por WhatsApp.";

export const metadata: Metadata = metadataPagina({
  titulo: TITULO,
  descripcion: DESCRIPCION,
  ruta: "/legal/privacidad",
});

export default function PrivacidadPage() {
  return (
    <LegalPage
      etiqueta="Legal"
      titulo="Aviso de privacidad"
      actualizado="Última actualización: 21 de diciembre de 2026"
      secciones={[
        {
          titulo: "Qué información recopilamos",
          parrafos: [
            "El carrito de compras vive únicamente en tu navegador (localStorage) — no llega a Sonoro a menos que decidas enviarlo.",
            "Cuando presionas «Pedir por WhatsApp», se abre una conversación de WhatsApp con el pedido ya redactado; a partir de ahí, lo que escribes y tu número de WhatsApp los ve Sonoro como en cualquier conversación de WhatsApp.",
            "Guardamos un registro interno de las cotizaciones que se envían por WhatsApp — los productos cotizados, la referencia del pedido, el subtotal y datos técnicos básicos del navegador — para dar seguimiento a pedidos y entender qué se cotiza más.",
            "Lo que escribes en «Preguntar» se registra de forma anónima para saber qué productos y temas se buscan: la consulta, el tema elegido y si hubo resultados. No te pedimos nombre ni teléfono, y si escribes un número de teléfono, lo ocultamos antes de guardarlo.",
            "Usamos Google Analytics para medir cómo se usa el sitio: las páginas que se visitan, los productos que se ven y se agregan al carrito, y los pedidos que se envían por WhatsApp, con su referencia y su monto. Google Analytics guarda cookies en tu navegador para distinguir una visita de otra.",
          ],
        },
        {
          titulo: "Si nos escribes por WhatsApp",
          parrafos: [
            "Los mensajes que nos envías por WhatsApp los contesta primero un asistente virtual: un programa que responde con los datos del catálogo y con las condiciones publicadas en este sitio. Una persona de Sonoro revisa las conversaciones y puede continuar cualquiera de ellas.",
            "Para contestarte, guardamos tu número de WhatsApp o, si usas nombre de usuario, el identificador que nos da WhatsApp; los mensajes de la conversación —lo que escribes, lo que contesta el asistente y lo que te escribe Sonoro—; y un resumen de ella (quién la atiende y por qué, los precios que te dio el asistente y, si una respuesta suya se descartó antes de enviarla, su texto) hasta 30 días después del último mensaje; después se borran solos.",
            "En esa conversación intervienen cuatro servicios: Meta, que opera WhatsApp; Zernio, que conecta nuestro número de WhatsApp con el asistente y no guarda el contenido de los mensajes; Anthropic, que procesa los mensajes para que el asistente redacte las respuestas; y Upstash, donde se guarda la conversación.",
            "Si quieres que borremos antes lo que guardamos de tu conversación, pídelo en la misma conversación de WhatsApp: una persona de Sonoro lo atenderá. Esto no borra la conversación que guarda WhatsApp, como cualquier otra (ver «Con quién se comparte»).",
          ],
        },
        {
          titulo: "Qué no recopilamos",
          parrafos: [
            "El sitio no tiene pago en línea, así que no pedimos ni almacenamos datos de tarjeta ni de pago. Tampoco necesitas crear una cuenta ni contraseña para navegar el catálogo o armar una cotización.",
          ],
        },
        {
          titulo: "Cómo usamos tu información",
          parrafos: [
            "Para dar seguimiento a tu cotización, coordinar el pedido contigo por WhatsApp, y para entender qué productos se cotizan más y con qué frecuencia.",
          ],
        },
        {
          titulo: "Con quién se comparte",
          parrafos: [
            "La conversación de WhatsApp queda en la plataforma de WhatsApp/Meta, como cualquier otra conversación tuya en esa aplicación. Quién más procesa los mensajes que nos envías por WhatsApp está explicado arriba, en «Si nos escribes por WhatsApp».",
            "El registro interno de cotizaciones se guarda en una hoja de cálculo de uso interno de Sonoro. No vendemos ni compartimos tu información con terceros de publicidad.",
            "Los datos de uso del sitio los recibe y procesa Google, a través de Google Analytics.",
          ],
        },
        {
          titulo: "Cuánto tiempo se conserva",
          parrafos: [
            "El carrito se conserva en tu navegador hasta que envías el pedido por WhatsApp —en ese momento se vacía— o hasta que lo borres tú mismo. El registro interno de cotizaciones se conserva mientras sea útil para dar seguimiento a pedidos. Lo que guardamos de las conversaciones por WhatsApp se conserva hasta 30 días después del último mensaje y después se borra solo, como se explica en «Si nos escribes por WhatsApp».",
          ],
        },
        {
          titulo: "Tus opciones",
          parrafos: [
            "Puedes borrar el carrito desde tu propio navegador en cualquier momento, y bloquear o borrar las cookies de Google Analytics desde la configuración de tu navegador. Si quieres que eliminemos tu registro de una cotización específica, escríbenos por WhatsApp.",
          ],
        },
        {
          titulo: "Cambios a este aviso",
          parrafos: [
            "Este aviso puede actualizarse conforme cambie lo que el sitio hace con tu información. La fecha de la última actualización aparece al inicio de esta página.",
          ],
        },
      ]}
    />
  );
}
