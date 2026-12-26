// Cómo habla la gente frente a cómo se llama el producto en el catálogo.
// Vocabulario de búsqueda mantenido a mano, como el de lib/seo/textos.ts: el
// catálogo no trae sinónimos y no hay de dónde sacarlos.
//
// Las claves van sin acentos, en minúsculas y en singular (la misma `raiz`
// que aplica busqueda.ts a lo que escribe el cliente). Los valores son
// palabras que SÍ aparecen en nombres, categorías o specs del catálogo: un
// sinónimo hacia una palabra que ningún producto trae no encuentra nada.
//
// Cada palabra de la consulta se busca tal cual Y por estas alternativas, y
// un producto que solo coincide por sinónimo puntúa por debajo del que dice
// la palabra escrita.
export const SINONIMOS: Readonly<Record<string, readonly string[]>> = {
  // Subwoofers
  sub: ["subwoofer"],
  woofer: ["subwoofer"],
  bajo: ["subwoofer"],
  grave: ["subwoofer"],
  // Bocinas
  parlante: ["bocina"],
  altavoz: ["bocina"],
  altoparlante: ["bocina"],
  speaker: ["bocina"],
  bafle: ["bocina"],
  midrange: ["medio rango"],
  mid: ["medio rango"],
  agudo: ["tweeter"],
  twiter: ["tweeter"],
  // Amplificadores
  planta: ["amplificador"],
  amp: ["amplificador"],
  mono: ["monoblock"],
  // Receptores
  radio: ["receptor"],
  estereo: ["receptor"],
  stereo: ["receptor"],
  autoestereo: ["receptor"],
  autoradio: ["receptor"],
  reproductor: ["receptor"],
  bluetooth: ["bt"],
  // Ecualizadores
  eq: ["ecualizador"],
  dsp: ["procesador"],
  // Cajones para subwoofer: en Guatemala, «caja».
  caja: ["cajon"],
  // Insonorización
  aislante: ["insonorizacion"],
  aislamiento: ["insonorizacion"],
  antivibracion: ["insonorizacion"],
  ruido: ["insonorizacion"],
  silenciador: ["insonorizacion"],
  // «lámina insonorizante»: la palabra sale en un solo nombre, y sin esto
  // «insonorizante» encontraba ese y ninguno de los otros seis.
  insonorizante: ["insonorizacion"],
  // Kits y cables
  cableado: ["cable", "kit"],
  // Potencia en puente (la hoja escribe «… @ 4 Ω puente»)
  bridge: ["puente"],
  bridged: ["puente"],
  puenteado: ["puente"],
  puenteada: ["puente"],
  // Bobinas
  dvc: ["doble bobina"],
  svc: ["simple bobina"],
};

// Palabras que no dicen nada del producto: conectores, y los términos que
// describen TODO el catálogo (es equipo de audio para carro: «bocinas para
// carro» solo pide «bocinas»). Se descartan de la consulta, salvo que sean
// lo único que se escribió.
export const PALABRAS_VACIAS: ReadonlySet<string> = new Set([
  "pero",
  // «Me cotiza…», «¿habrá…?», «me interesa», «info»: también son cómo se pide.
  "cotiza",
  "cotizan",
  "cotizas",
  "cotizame",
  "habra",
  "habran",
  "tendra",
  "tendran",
  "tendrian",
  "tendras",
  "interesa",
  "interesan",
  "quisiera",
  "estoy",
  "estamos",
  "info",
  "informacion",
  "a",
  "que",
  "de",
  "del",
  "la",
  "el",
  "los",
  "las",
  "un",
  "una",
  "para",
  "con",
  "por",
  "en",
  "y",
  "o",
  "mi",
  // Palabras de pregunta («cuál es su horario»): como término de texto
  // coincidían por pedazo de palabra con medio catálogo («es» dentro de
  // «Subwoofers», «me» dentro de «Memphis»: 130 y 137 productos) y una
  // pregunta cualquiera caía en la búsqueda «parcial» con cientos de
  // resultados sin relación. «se» no está: es un código real (P165-SE).
  "es",
  "son",
  "me",
  "te",
  "si",
  "no",
  "lo",
  "al",
  "ya",
  "hay",
  // Los verbos con que se pide: «¿tenés…?», «ocupo…», «ando buscando…». Sin
  // ellos la búsqueda quedaba en «parcial» y el chat la olvidaba.
  "tenes",
  "tienes",
  "tiene",
  "tienen",
  "vende",
  "venden",
  "vendes",
  "maneja",
  "manejan",
  "manejas",
  "ofrecen",
  "ocupo",
  "necesito",
  "quiero",
  "busco",
  "ando",
  "buscando",
  "usted",
  "ustedes",
  "cual",
  "cuales",
  "como",
  "cuanto",
  "cuanta",
  "cuantos",
  "donde",
  "quien",
  "vehiculo",
  "vehiculos",
  // «audio marino», «equipo para lancha», «productos de Memphis»: describen
  // todo el catálogo, igual que «vehículo». Con un filtro al lado, «audio
  // marino» daba 0 resultados porque ningún producto marino dice «audio»
  // (solo, «audio» sigue buscándose: nunca es lo único que se descarta).
  "audio",
  "equipo",
  "equipos",
  "producto",
  "productos",
  // «unas bocinas», «tu bocinas»: el artículo y el posesivo no describen nada.
  // Sin ellos, «unas» (raíz «una», que traen los accesorios) escondía las 118
  // bocinas detrás de tres productos.
  "unos",
  "unas",
  "tu",
  "tus",
  "su",
  "sus",
  "mis",
  // «precio menos de 1000»: describe el filtro, como «potencia».
  "precio",
  "precios",
  "costo",
  "costos",
  // «que cueste menos de 1500», «algo que valga 500»: lo mismo, dicho con verbo.
  "cueste",
  "cuesten",
  "valga",
  "valgan",
  // «subwoofers marca memphis»: la palabra presenta a la marca, no la busca.
  // Ningún producto la trae en nombre, categoría ni specs.
  "marca",
  "marcas",
  "modelo",
  "modelos",
  // «potencia mayor a 1000»: la palabra describe el filtro, no el producto.
  "potencia",
  // Lo que queda de una comparación («menos de», «hasta») cuando su número
  // no era un filtro.
  "menos",
  "mas",
  "menor",
  "mayor",
  "maximo",
  "minimo",
  "hasta",
  "desde",
  "entre",
  "estable",
  "estables",
]);

// Lo que se dice de más al escribir («tengo 900 nomás», «…gracias», «…por
// ahora»): no describe ningún producto. Como término dejaba sin resultados un
// tope bien leído y cambiaba el orden, así que se quita de la consulta salvo
// que sea lo único escrito. Las que coinciden con PALABRAS_VACIAS («por»,
// «en», «que») no van acá.
export const MULETILLAS: ReadonlySet<string> = new Set(
  (
    "solo solamente unicamente nomas nada gracias porfa porfavor favor ahora ahorita sobra " +
    "total efectivo ofrece aprox aproximadamente quetzal quetzales presupuesto algo " +
    // «Un par de bocinas», «quiero ver radios», «las mejores bocinas»: como
    // texto calzaban con un pedazo de otra palabra («par» en «parlante»).
    "par ver juego juegos mejor mejores original originales"
  ).split(" "),
);

// Cómo se escriben las marcas, para «sin Memphis» o «no Rockford». Una marca
// nueva se agrega acá; mientras no esté, «sin X» se busca como cualquier texto.
export const MARCAS_ESCRITAS: Readonly<Record<string, string>> = {
  // El orden importa: la grafía larga va antes que la corta que la abre.
  memphis: "Memphis",
  mempis: "Memphis",
  menphis: "Memphis",
  memfis: "Memphis",
  "rockford fosgate": "Rockford Fosgate",
  "rockfort fosgate": "Rockford Fosgate",
  "rokford fosgate": "Rockford Fosgate",
  rockford: "Rockford Fosgate",
  rockfort: "Rockford Fosgate",
  rokford: "Rockford Fosgate",
  rocford: "Rockford Fosgate",
  "cerwin vega": "Cerwin Vega",
  "cervin vega": "Cerwin Vega",
  cerwin: "Cerwin Vega",
  cervin: "Cerwin Vega",
  pioneer: "Pioneer",
  pionner: "Pioneer",
  pioner: "Pioneer",
  kbt: "KBT",
  focal: "Focal",
  jbl: "JBL",
  soundskins: "SoundSkins",
};

// Marcas y modelos de carro comunes acá, y las palabras genéricas. Un número
// como 2015 tras «tengo» es plata salvo que detrás venga una de estas: ahí es el
// año del carro. La lista decide el caso raro, a propósito: si falta un modelo,
// se lee un presupuesto; si la lista fuera la de lo que puede seguir a la
// plata, cada palabra olvidada se comería un presupuesto.
export const PALABRAS_DE_CARRO: readonly string[] = (
  "carro auto automovil vehiculo camioneta pickup picop camion moto modelo " +
  "toyota honda nissan mazda hyundai kia mitsubishi suzuki chevrolet chevy ford volkswagen vw " +
  "isuzu jeep dodge ram bmw mercedes audi subaru daihatsu jac chery byd mg peugeot renault " +
  "fiat mini porsche lexus acura volvo gmc geely haval changan harley " +
  "corolla yaris hilux prado tacoma tundra camry rav4 civic crv hrv accord sentra versa march " +
  "frontier navara pathfinder xtrail accent elantra tucson sportage rio picanto mazda3 cx5 bt50 " +
  "l200 outlander lancer montero swift vitara jimny explorer ranger escape focus fiesta f150 " +
  "cherokee wrangler golf jetta amarok gol aveo spark colorado silverado"
).split(" ");

// Palabras comunes en español que el catálogo no trae: están bien escritas, así
// que no se leen como error de otra. Sin esto «atrás» → «otra», «potente» →
// «puente», «rojo» → «mojo» o «factura» → «altura», y se mostraban sus
// resultados. Se agregan las que se ven fallar; las que el catálogo sí trae no
// hacen falta acá.
export const PALABRAS_BIEN_ESCRITAS: ReadonlySet<string> = new Set(
  [
    "abajo atras centro derecho frente abierto",
    "potente fuerte malo mala peor mediano mediana delgado delgada roto rota",
    "cara caro rojo roja plateado plateada",
    "factura local envio xela algo voces vatio vatios cita",
    "tablero consola mapa casa reparan combo personas pasajeros",
  ].flatMap((linea) => linea.split(" ")),
);

/**
 * Los sinónimos de una palabra, o `[]`. Es la ÚNICA forma de leer SINONIMOS con
 * lo que escribió el cliente: `SINONIMOS[palabra] ?? []` devuelve la función
 * heredada de Object.prototype con «constructor» o «__proto__», y quien
 * recorre el resultado revienta (`/buscar?q=constructor` caía a «This page
 * couldn't load»).
 */
export function sinonimosDe(palabra: string): readonly string[] {
  return Object.hasOwn(SINONIMOS, palabra) ? SINONIMOS[palabra] : [];
}

/**
 * Las palabras que nombran una CATEGORÍA de uso (la columna `categoria` del
 * libro: carro, marino, motorsports) y no un producto. No se buscan como
 * texto: filtran por el dato `uso`, así que un producto marino cuyo nombre no
 * diga «marino» también aparece. Un producto sin `uso` cuenta como «carro»,
 * que es de donde viene el catálogo.
 */
export const USO_PALABRAS: Readonly<Record<string, "carro" | "marino" | "motorsports">> = {
  carro: "carro",
  carros: "carro",
  auto: "carro",
  autos: "carro",
  automovil: "carro",
  marino: "marino",
  marinos: "marino",
  marina: "marino",
  marinas: "marino",
  marine: "marino",
  nautico: "marino",
  nautica: "marino",
  lancha: "marino",
  lanchas: "marino",
  bote: "marino",
  botes: "marino",
  barco: "marino",
  barcos: "marino",
  yate: "marino",
  yates: "marino",
  embarcacion: "marino",
  embarcaciones: "marino",
  motorsports: "motorsports",
  motorsport: "motorsports",
  powersports: "motorsports",
  powersport: "motorsports",
  utv: "motorsports",
  utvs: "motorsports",
  atv: "motorsports",
  atvs: "motorsports",
  rzr: "motorsports",
  sxs: "motorsports",
  "side-by-side": "motorsports",
  moto: "motorsports",
  motos: "motorsports",
  motocicleta: "motorsports",
  motocicletas: "motorsports",
  cuatrimoto: "motorsports",
  cuatrimotos: "motorsports",
  todoterreno: "motorsports",
};

/**
 * Cómo se dice una medida en la calle y cómo la publica el fabricante (diciembre
 * de 2026, hoja «Chat»): quien escribe «bocinas de 6 pulgadas» o «bocina 6”
 * memphis» busca las de 6.5" (o 6.75"), y «de 5» son las de 5.25". El catálogo
 * no trae bocinas de 6" ni de 5", así que antes caían a lo más cercano y
 * mezclaban las de 5.25" con las de 6.5". Vale solo para la medida escrita
 * con su unidad (`6"`): un 6 suelto es también el de «Stage 6», y «bocinas 6»
 * sigue mostrando lo más cercano. No es una
 * equivalencia de montaje (el selector de vehículos sigue sin tenerlas): solo
 * dice qué se buscó, y la búsqueda lo avisa («Tamaño 6" leído como 6.5"»).
 * Las claves y los valores van en la forma de `canonizar`.
 */
export const MEDIDAS_COMERCIALES: Readonly<Record<string, readonly string[]>> = {
  '5"': ['5.25"'],
  '6"': ['6.5"', '6.75"'],
};

/** Las medidas que una medida escrita también nombra (`6"` → `6.5"`, `6.75"`). */
export function medidasComercialesDe(medida: string): readonly string[] {
  return Object.hasOwn(MEDIDAS_COMERCIALES, medida) ? MEDIDAS_COMERCIALES[medida] : [];
}
