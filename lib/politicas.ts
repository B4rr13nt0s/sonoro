// Textos de política confirmados por el negocio, en UN solo lugar. Los leen
// las páginas legales, llms.txt y el chatbot: si el negocio cambia una
// condición, cambia acá y las tres superficies dicen lo mismo. Lo que NO está
// definido (qué es una instalación compleja, precios de
// instalación) no tiene constante: CLAUDE.md § Decisiones abiertas.
import { UMBRAL_ENVIO_GRATIS_CENTS } from "./cart/envio.ts";
import { formatQ } from "./format/precio.ts";

export const ENVIO_SALVEDAD = "Aplican restricciones según destino y volumen del pedido.";

/** CLAUDE.md regla 7: la frase pública de envíos, siempre con su salvedad. */
export const ENVIO_PUBLICO = `Envíos gratis a todo el país. ${ENVIO_SALVEDAD}`;

/**
 * Primer párrafo de «Envíos» de /legal/terminos. El monto sale del umbral que
 * decide `envioGratis()`, no de un literal.
 */
export const ENVIOS = `Envíos gratis a todo el país en pedidos con un total mayor a ${formatQ(UMBRAL_ENVIO_GRATIS_CENTS)}; en pedidos de ${formatQ(UMBRAL_ENVIO_GRATIS_CENTS)} o menos, el envío es por cobrar. ${ENVIO_SALVEDAD}`;

/** La frase de la ficha de producto. /legal/terminos conserva la suya. */
export const TIEMPO_ENTREGA = "El tiempo de entrega varía según el departamento.";

/** CLAUDE.md regla 6. */
export const CUOTAS = "Hasta 6 pagos precio contado.";

export const CUOTAS_CONDICIONES =
  "Las condiciones de pago se acuerdan directamente con Sonoro al confirmar el pedido por WhatsApp.";

/**
 * La frase de instalación, en un solo lugar (CLAUDE.md regla 1): el párrafo
 * «Instalación» de /legal/terminos, la respuesta de instalación del chat y el
 * final de los resultados del selector de vehículos de /buscar. Texto del
 * negocio, palabra por palabra (noviembre de 2026).
 */
const INSTALACION_COMPLEJA =
  "En caso de que se requiera una instalación más compleja, accesorios o componentes para llevar a cabo el trabajo, dicha instalación y artículos adicionales se cobran por aparte y tienen un costo añadido.";
export const INSTALACION = `Incluye instalación básica. ${INSTALACION_COMPLEJA}`;

/**
 * Cómo se instala. Abre con la frase de Byron («En la compra de nuestros
 * productos se incluye una instalación básica»): «la instalación incluye lo
 * básico» dice otra cosa. Con cita, y adelanto si es compleja. Aprobado
 * por Byron el 18 de diciembre de 2026; solo lo usa el bot de WhatsApp.
 * No define qué es básica o compleja ni precios (CLAUDE.md § Decisiones abiertas).
 */
export const INSTALACION_PROCESO = `En la compra de nuestros productos se incluye una instalación básica. ${INSTALACION_COMPLEJA} Las instalaciones se realizan con cita: si usted adquiere un producto y desea que se lo instalemos, acordamos un día y una hora. Si la instalación es compleja, además del pago de los productos se da un adelanto del valor de la instalación cotizada. Sonoro solamente instala productos vendidos por Sonoro.`;

/** CLAUDE.md regla 4. */
export const GARANTIA_ALCANCE = "La garantía de Sonoro cubre únicamente desperfectos de fábrica.";

/** Primer párrafo de «Qué anula la garantía» de /legal/garantias. */
export const GARANTIA_ANULA =
  "La garantía se pierde si hay evidencia de mal uso del producto, o de una instalación incorrecta hecha fuera de Sonoro.";

/**
 * Plazo para reclamar e instalación de terceros (Byron, 18 de diciembre de
 * 2026): /legal/garantias, el chat y el bot de WhatsApp. La revisión del bot
 * (lib/whatsappBot/revision.ts) la lee de aquí y no deja pasar otro plazo.
 */
export const GARANTIA_PLAZO =
  "Sonoro acepta reclamos hasta 6 meses después de la compra del producto.";
export const GARANTIA_TERCEROS =
  "Si el producto lo instaló un tercero y cuenta con algún daño, Sonoro no puede hacerse responsable y la garantía no cubre ese daño.";

/** Primer párrafo de «Cómo funciona un pedido» de /legal/terminos. */
export const COMO_PEDIR =
  "Agregas productos al carrito, revisas el resumen en /carrito y presionas «Pedir por WhatsApp». Eso abre una conversación de WhatsApp con el pedido ya redactado — el pedido se confirma en esa conversación con Sonoro, no al presionar el botón.";

/**
 * Cómo pedir, para el bot de WhatsApp: el cliente ya está en el chat, así que
 * el pedido se termina ahí y el sitio va después, como otra opción. La segunda
 * frase es de Byron, palabra por palabra (18 de diciembre de 2026), más la
 * dirección. `sitio` es la URL base del sitio (`absoluteUrl("/")`).
 */
export function comoPedirBot(sitio: string): string {
  return `Díganos por aquí qué productos quiere y el pedido se finaliza en esta misma conversación. De igual manera, siempre puede pedir cualquiera de nuestros productos por medio de nuestro sitio web y sólo finalizar su compra por este medio: ${sitio}`;
}

/**
 * Métodos de pago y descuento, solo para el bot de WhatsApp (Byron, 18 de
 * diciembre de 2026). El descuento es condicional y sin porcentaje ni monto:
 * La revisión de sentido (lib/whatsappBot/revision.ts) no deja pasar otra cosa.
 */
export const PAGOS_BOT =
  "Aceptamos pagos por transferencia o con tarjeta (NeoLink), y ofrecemos hasta 6 pagos precio contado por medio de NeoCuotas.";
export const DESCUENTO_BOT =
  "Si su método de pago es por transferencia, se le podría hacer un descuento.";

/** Recoger en la tienda y factura (Byron, 18 de diciembre de 2026), solo para el bot de WhatsApp. */
export const RECOGER_BOT =
  "Si desea recoger su pedido, con gusto puede pasar a la tienda dentro del horario establecido.";
export const FACTURA_BOT = "Damos factura, también con NIT de empresa.";

/** CLAUDE.md regla 3. */
export const SIN_PAGO_EN_LINEA = "No hay pago en línea.";
