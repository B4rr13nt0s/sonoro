/**
 * El teléfono de venta al por mayor (BUSINESS_WHOLESALE_PHONE): otro número que
 * el de contacto y el de pedidos. Se muestra como se escribió en la variable y
 * el enlace de WhatsApp, sin mensaje prellenado, sale de sus dígitos con el 502
 * de Guatemala. Sin un número de ocho dígitos (con o sin 502), no se muestra.
 */
export function telefonoMayoreo(valor: string | undefined): { texto: string; href: string } | null {
  const texto = valor?.trim() ?? "";
  const digitos = texto.replace(/\D/g, "");
  const nacional = digitos.length === 11 && digitos.startsWith("502") ? digitos.slice(3) : digitos;
  if (nacional.length !== 8) return null;
  return { texto, href: `https://wa.me/502${nacional}` };
}
