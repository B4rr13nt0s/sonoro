# CLAUDE.md — Sonoro

Contexto permanente del proyecto. Léelo antes de tocar cualquier archivo.

Este documento **reemplaza** al `CLAUDE.md` que venía dentro del handoff de diseño. Es la única autoridad. Si algo en `design/` contradice este archivo, manda este archivo.

---

## Qué es Sonoro

Tienda en línea de equipo de audio para carro, marino y motorsports en Guatemala. **Vende producto, nada más.**

Empezó con audio para carro y el catálogo ya trae equipo marino y de motorsports (lanchas, UTV, motos). En el copy va «carro, marino y motorsports», nunca «para vehículos»: «carro» es lo que más se busca. Títulos y descripciones de cada página salen de `lib/seo/textos.ts`, y ahí vive, a mano, qué categorías tienen equipo marino o de motorsports — el catálogo trae un campo `uso` (columna `categoria` del libro, desde octubre de 2026), lo leen /buscar (el filtro «Categoría» y palabras como «marino» o «lancha», ver § Patrones) y los datos del selector de vehículos; la tabla de `textos.ts` sigue a mano porque `uso` es de cada producto, no de la categoría.

En esta etapa **no hay pago en línea.** El sitio es un catálogo con carrito; el pedido se cierra por WhatsApp. La estructura de datos está diseñada para que agregar pago en línea después sea sumar un módulo, no reescribir.

---

## Reglas que no se rompen

1. **Sonoro sí instala, y la instalación básica va incluida en el precio de cada producto.** Una instalación más compleja tiene **costo adicional**, y al comprador se le informa **al cerrar el pedido** si lo que lleva requiere una básica o una compleja. Lo que sigue prohibido es inventar lo que no está definido: qué cuenta como básica o compleja, precios, plazos, agenda o taller propio (ver Decisiones abiertas). Este punto cambió el 17 de septiembre de 2026; antes Sonoro no instalaba, así que queda copy viejo dando vueltas — al toparte con «la instalación la hace el taller de tu preferencia», corregilo. La frase pública vive en UN solo lugar, `INSTALACION` (`lib/politicas.ts`, texto del negocio de noviembre de 2026), y la leen `/legal/terminos`, la respuesta de instalación del chat y los resultados del selector de vehículos.
2. **Sonoro no asesora ni recomienda.** Prohibido el copy de criterio experto sobre qué le queda al cliente: «te ayudamos a escoger», «el equipo perfecto para tu carro», «te armamos tu sistema», «nuestros expertos». El sitio presenta datos del producto; el cliente decide.
3. **No hay pago en línea.** No existe página de checkout, ni pasarela, ni campos de tarjeta, ni copy que diga «pagar», «comprar ahora» o «finalizar compra». El carrito termina en WhatsApp.
4. **Garantía:** únicamente por **desperfecto de fábrica**. Se pierde si hay evidencia de mal uso o de una instalación incorrecta hecha fuera de Sonoro. No inventes plazos ni condiciones adicionales (ver Decisiones abiertas).
5. **Precios:** `Q 2,450.00`. Símbolo, espacio, coma de miles, **dos decimales siempre**. Sin excepciones. Siempre con IVA incluido.
6. **Financiamiento: máximo 6 pagos.** La línea bajo el precio es `o Q 408.34 al mes × 6`. La frase para condiciones es exactamente «Hasta 6 pagos precio contado.»
7. **Envíos:** «Envíos gratis a todo el país», siempre acompañado de «Aplican restricciones según destino y volumen del pedido».
8. **Las variantes no son selectores.** Un subwoofer 12" doble 2 Ω y uno 12" doble 4 Ω son **dos productos distintos**, con nombre y código propios. En la ficha, impedancia y tamaño se muestran como datos, no como opciones.
9. **Idioma:** español de Guatemala. Quetzales. Términos técnicos en su forma común (RMS, clase D, AWG, CarPlay).
10. **No agregues secciones, banners ni copy de relleno sin pedirlo.** Si una sección se ve vacía es un problema de layout, no falta de contenido.

---

## Modelo de conversión: carrito → WhatsApp

El usuario vive una experiencia de carrito completa. Lo único distinto de una tienda transaccional es el último paso.

**Flujo:** Agregar al carrito → `/carrito` con líneas, cantidades y totales → botón **«Pedir por WhatsApp»** → se abre `wa.me` con el mensaje ya redactado.

**Mensaje generado:**

```
Hola Sonoro, quiero pedir:

1x Serie SQ 12" D2 (SQ12-D2) — Q 2,450.00
2x Memphis PRX 6.5" (PRX60C) — Q 1,180.00 c/u

Subtotal: Q 4,810.00
Envío: gratis
Total: Q 4,810.00
Ref: SNR-A7K2M
```

**Envío:** es gratis solo si el total es **mayor a Q 500.00** (`UMBRAL_ENVIO_GRATIS_CENTS`, `lib/cart/envio.ts`; exactamente Q 500.00 paga envío). Debajo, el resumen del carrito y el mensaje dicen «Por cobrar» (`Envío: Por cobrar`) y el monto no se suma al total. Un solo lugar decide: `envioGratis()`, que usan `/carrito` y `buildOrderMessage`. En el resumen, «Tiempo de entrega» (antes «Entrega») y, en la ficha de producto, «Envíos a todo el país» y «El tiempo de entrega varía según el departamento». El pie, la portada y `llms.txt` dicen «Envíos gratis a todo el país. Aplican restricciones según destino y volumen del pedido.» (regla 7) **sin nombrar el mínimo, a propósito** (decisión del negocio, octubre de 2026): «envíos gratis» no promete que todos lo sean, y la salvedad de volumen del pedido cubre el mínimo. El monto exacto lo dicen el carrito y `/legal/terminos`. No hay que agregar «en pedidos que superan el monto mínimo» ni el monto a esas frases.

Una línea bajo pedido lleva al final la misma marca que su etiqueta: `1x Tweeters Punch P1 de 1" P1T-S (P1T-S) — Q 1,450.00 · bajo pedido`. Lo disponible no lleva marca, y lo agotado no llega al mensaje: se quita del carrito (ver abajo).

**Reglas del carrito:**

- El botón dice **«Pedir por WhatsApp»**. Nunca «Proceder al pago», «Pagar» ni «Finalizar compra».
- El resumen conserva el diseño del handoff: subtotal, envío, total en 28px, cuota, botón negro a todo el ancho, condiciones en mono al final.
- **ID de pedido corto** (`SNR-XXXXX`) visible en pantalla y en el mensaje: vendedor y cliente hablan del mismo pedido. Sale de `buildOrderRef` (`lib/whatsapp/ref.ts`) y se calcula con el carrito ENTERO: su `createdAt` **más su contenido** (sku, cantidad y precio de cada línea, ordenadas por sku). Con solo `createdAt` identificaba un carrito y no un pedido — en la hoja del negocio quedó `SNR-S8CAM` el 25 de agosto de 2026 con dos pedidos distintos, porque el mismo cliente volvió, cambió los productos y el Ref no se movió. Los cinco caracteres no cambian: meter más datos en la cuenta reparte el hash, no lo alarga.
- **Al pulsar «Pedir por WhatsApp» el carrito se vacía**, en un `setTimeout` y no en el propio clic: vaciarlo sincrónicamente desmonta el enlace mientras el navegador todavía no ejecutó la navegación, y WhatsApp no llega a abrirse. El pedido siguiente nace con su propio `createdAt` y su propio Ref. Consecuencia asumida: quien vuelve a la pestaña del carrito después de pedir lo encuentra vacío, sin pantalla de confirmación — esa pantalla sigue en la lista de lo que falta diseñar.
- **El mensaje lleva siempre la lista completa**, tenga las líneas que tenga. Hasta el 25 de septiembre de 2026, con más de ~15 líneas mandaba el `Ref` y un enlace a `/carrito` — pero el carrito vive en el `localStorage` de cada navegador: el vendedor abría el enlace y veía el suyo, vacío, y el cliente tampoco, porque el pedido vacía el carrito. Los pedidos grandes llegaban sin productos. No reintroducir un enlace al carrito salvo que el enlace lleve el pedido adentro.
- **El carrito se sincroniza entre pestañas** con el evento `storage` (`lib/cart/context.ts`). Antes cada pestaña guardaba su copia y la última borraba lo que había agregado la otra. Lo que llega de otra pestaña se adopta tal cual, sin reescribirlo, y tampoco se guardan las correcciones de lo adoptado (`AlmacenCarrito.deOtraPestaña`, hasta el primer cambio propio; sí se aplican EN MEMORIA, para que su aviso salga una vez y no en cada visita a /carrito): ese carrito ya viene corregido contra el catálogo de la otra, y dos pestañas de /carrito a la vista con catálogos distintos —una abierta antes de un deploy que cambió un precio— se corregían de vuelta sin fin (190 escrituras en 40 ciclos). Cada cambio propio se guarda en el MISMO llamado que lo hace, no en un efecto: con el guardado en un efecto, un evento `storage` que llegaba entre el cambio y la escritura se llevaba el cambio local. Al cargar la página el carrito solo se reescribe si `leerCarrito()` tuvo que normalizarlo (migración, tope de 99, corrupto): cada escritura despierta a todas las demás pestañas.
- **El carrito avisa lo que corrigió al abrirse** (`components/cart/avisos.ts`): un precio que cambió («El precio de X cambió de Q 700.00 a Q 800.00.»), un producto que dejó de venderse («Se quitó X del carrito: ya no está a la venta.») o uno que se agotó («Se quitó X del carrito: está agotado.»), en la misma tarjeta que usan los productos omitidos de `/comparar`. **`localStorage` guarda el carrito tal como lo armó el cliente, sin corregir; lo que se muestra, se suma y se pide se DERIVA en cada render con `reconcile()` contra el catálogo, y los avisos son la diferencia entre los dos** (`lib/cart/context.ts`). Solo `/carrito`, al mostrar los avisos **con la pestaña a la vista**, guarda el carrito corregido (`descartarCambios`), y ahí la diferencia desaparece: salen una sola vez, aunque la corrección haya pasado en otra página o en otra pestaña. Ninguna pestaña escribe correcciones por su cuenta, así que dos pestañas con catálogos distintos (una abierta antes de un deploy) no se corrigen una a la otra en bucle. Hasta septiembre de 2026 el carrito se guardaba ya corregido al cargar, eso borraba la evidencia, y los avisos vivían aparte con marcas de tiempo, una marca de «visto hasta» y avisos en memoria: no volver a eso. Al pedir, el aviso se va con el carrito. Lo bajo pedido **se puede pedir igual** —el vendedor confirma— y lleva en su línea la misma píldora que la ficha.
- **Lo agotado no se agrega al carrito.** En la ficha y en `/comparar`, el botón «Agregar al carrito» de un producto agotado queda gris, deshabilitado y dice «Agotado» (`claseBotonInactivo` en `components/ui/boton.ts`, el mismo gris de la confirmación «Has añadido…»); la ficha esconde además el selector de cantidad. Una línea que ya estaba en el carrito y se agotó después **se quita al abrirlo** (`reconcile`, tipo `eliminado_agotado`), con su aviso: «Se quitó X del carrito: está agotado.» Hasta que `/carrito` la quita, la línea sigue en `localStorage` pero fuera de todo lo que se muestra, se cuenta y se pide; si el producto vuelve a estar disponible antes, reaparece — el cliente nunca vio el aviso de que se había ido. Borrarla antes, sin aviso, obligaría a volver a guardar los avisos aparte.
- **Máximo 99 unidades por línea** (`MAX_CANTIDAD_POR_LINEA`), aplicado en el reducer y no solo en la interfaz.
- El número va en `NEXT_PUBLIC_WHATSAPP_NUMBER`. Nunca incrustado en el código.
- **El estado del carrito no conoce WhatsApp.** WhatsApp es un consumidor del carrito, igual que lo será el checkout en el futuro.

**Estructura del ítem** (diseñada como si ya hubiera pagos):

```ts
CartItem {
  sku            string
  qty            number
  unitPriceCents number        // snapshot al agregar
  currency       'GTQ'
  nombreSnapshot string
  imagenSnapshot string | null
  addedAt        ISO8601
}
Cart { schemaVersion: number; items: CartItem[]; createdAt; updatedAt }
```

Totales siempre calculados, nunca almacenados. `schemaVersion` en `localStorage`: si no coincide, migrar o descartar limpiamente. **Nunca crashear con un carrito viejo.**

---

## Datos

### Formato de precio

Una sola función `formatQ(cents: number): string` en `lib/format/`, usada por la UI, el mensaje de WhatsApp y las imágenes OG. Cero formateo inline.

- Salida: `Q 2,450.00` · `Q 89.50` · `Q 12,300.00` · `Q 0.00`
- El espacio es **espacio duro** (`\u00A0`). Con espacio normal el navegador rompe la línea entre la `Q` y la cifra.
- Implementar con `Intl.NumberFormat('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })` y anteponer `'Q' + '\u00A0'` a mano. **No usar `style: 'currency'`**: la salida del símbolo varía entre versiones de ICU.
- Cuotas: `Math.ceil` al centavo. `Q 2,450.00 / 6 → Q 408.34`.

### Esquema de producto

```ts
sku                string   // canónico, inmutable. VISIBLE al cliente como «Código»
slug               string   // URL, INMUTABLE una vez publicado
nombre             string   // «Serie SQ 12" D2»
marca              string
categoria          string
descripcionCorta   string   // una línea, va bajo el título
uso                ('carro' | 'marino' | 'motorsports')[]?  // columna `categoria` del libro; NO es la categoría del sitio
specsDestacadas    Spec[]   // ORDENADAS, 3–4, junto al precio
specsFicha         Spec[]   // ORDENADAS, ficha técnica completa
precioCents        number   // ENTERO, centavos, IVA INCLUIDO
precioAntesCents   number?  // columna precio_antes; la ficha lo muestra tachado junto al precio
moneda             'GTQ'
disponibilidad     'disponible' | 'bajo_pedido' | 'agotado'
imagenes           Imagen[] // puede estar vacío → placeholder
garantiaMeses      number?
destacado          boolean
activo             boolean
```

`Spec = { etiqueta: string; valor: string }` — **arreglo ordenado, no objeto.** El orden en que aparecen es decisión editorial y debe respetarse.

- **El `sku` es el código del fabricante tal como lo publica cada marca, sin normalizar** — no una convención propia de Sonoro. Se permiten mayúsculas, dígitos, y espacio, punto o guion como separadores internos (`ACX 165`, `MJP800.4`, `SQ12-D2`), nunca dobles ni al inicio o al final. Debe coincidir exactamente con el código de la factura del distribuidor, porque viaja tal cual al cliente como «Código» y en los mensajes de WhatsApp.
- **`destacado` tiene tres efectos concretos, y ninguno es «producto importante» en abstracto:** aparecer en `/productos`, aparecer en la sección **Destacados** de la portada (un carrusel con TODOS, en orden aleatorio; ver § Patrones), y ordenar primero en todos los listados (el orden «relevancia», ver § Rutas). Marcar un producto es decidir que salga adelante en esos tres lugares — no una nota editorial sin consecuencia.
- **Precios almacenados en centavos enteros.** Nunca `float`.
- **No guardar precio base sin IVA.** Si se necesita, se deriva.
- La ficha técnica cierra siempre con «Datos publicados por el fabricante.»

### Fuente de verdad

```
Google Sheets → descargar .xlsx → data/source/catalogo.xlsx   (superficie de edición)
                                        ↓ npm run import:catalog
                                  data/source/catalogo.csv     (GENERADO, solo para el diff de Git)
                                  data/catalog.json · brands.json · taxonomy.json
                                  reports/import-errors.md · price-diff.md
```

**Los libros se publican con un botón, sin la computadora** (diciembre de 2026; guía en `docs/publicar-catalogo.md`, diseño en `docs/superpowers/specs/2026-12-15-publicar-catalogo-design.md`). Cada libro tiene su menú, «Sonoro → Publicar catálogo» y «Sonoro → Publicar vehículos», que lanza su proceso (`.github/workflows/publicar-catalogo.yml` y `publicar-vehiculos.yml`). El proceso baja el libro de Drive con una cuenta de servicio (`scripts/publicar/bajar-libro.ts`), corre el importador sin tocarlo, las pruebas y, si todo pasa, hace commit de `data/` en `main` como `github-actions[bot]`. **El libro de Sheets manda**: cada pulsación sobrescribe su `.xlsx`. Antes de lanzar, el botón del catálogo revisa EN EL LIBRO, contra el `catalog.json` de `main`, los precios que cambian más de 50 %, los menores que Q 10.00, un `precio_antes` que no es mayor que el precio y más de 10 productos que pasan a agotado o inactivos, y los muestra con «Revisar» o «Publicar igual» (`docs/apps-script/revision-catalogo.gs`, probado en Node por `scripts/publicar/revision-catalogo.test.ts`). El proceso del catálogo corre también `import:vehiculos` con el libro de vehículos del repo, porque un cambio del catálogo puede rechazar filas de vehículos y romper el build de Vercel, y frena si un slug publicado cambió sin su 301 (`scripts/publicar/slugs-cambiados.ts`). Los push del proceso **no disparan `ci.yml`**: por eso las pruebas unitarias van dentro; e2e y Lighthouse no corren ahí. El camino manual (`npm run import:catalog` en local) sigue valiendo. Los `.gs` de `docs/apps-script/` son copias: al cambiarlos, hay que volver a pegarlos en el editor de Apps Script de su libro.

El libro tiene una hoja por categoría —**la hoja ES la categoría**, no hay columna que la diga— más `ESPECIALES`, para sistemas completos. El contrato de cada hoja (columnas, obligatorios, specs generadas, orden de destacadas) vive en **una sola tabla**: `scripts/catalogo/hojas.ts`.

- **La columna `categoria` de cada hoja es el USO, no la categoría del sitio** (esa es la hoja). Es obligatoria, y acepta `carro`, `marino` y `motorsports`, solos o separados por coma. En `catalogo.csv` sale como `uso`. Es la 12.ª columna del bloque común.
- **Specs libres:** hasta diez pares, pero una hoja puede traer menos (AMPLIFICADORES trae nueve). Etiqueta sin valor = dato no publicado: se omite y queda en Alertas; valor sin etiqueta rechaza la fila. `specsFicha` va de 3 filas (las destacadas; un accesorio simple no publica más) a `MAX_SPECS_FICHA` = 16.
- **Potencia de Amplificadores:** no es un número. En la forma estricta («900 W @ 4 Ω · 1,600 W @ 2 Ω») se guarda `[{w, ohm}]`; en la descriptiva («180 W × 4 @ 2 Ω · 360 W × 2 @ 4 Ω puente») se guarda y muestra el texto tal cual. `dimensiones` es «## × ## × ## mm».
- **El slug se lleva a minúsculas al importar** (un sku con mayúscula copiado a mano como slug no rechaza la fila).
- **Las specs derivables se GENERAN** desde los campos normalizados (`medida`, `impedancia_ohm`…) con `lib/catalog/labels.ts`; en la hoja solo se escriben las que no se deducen. Una spec libre con la etiqueta de una generada **gana**, y si su primer número contradice al campo, `import-errors.md` lo advierte.
- **Destacadas:** las tres primeras según la prioridad de la hoja. **Ficha:** destacadas, luego el resto de generadas, luego libres. **Entran todas, sin recorte**: el 16 de `MAX_SPECS_FICHA` (`lib/catalog/types.ts`) es el techo de la hoja con más specs posibles —Bocinas, 6 generadas más 10 libres—, y `specs.test.ts` falla si una hoja nueva lo supera. Hasta octubre de 2026 el tope era 10 y recortaba 32 fichas, entre ellas «Fusible recomendado» de siete amplificadores R2.
- **`catalogo.csv` no se edita.** Es determinista —columnas en orden fijo en código, filas por categoría y sku en puntos de código— para que `git diff` muestre solo cambios reales. Incluye las filas rechazadas: es el registro de la fuente.
- **Sistemas:** los productos de `ESPECIALES` llevan `categoria: "Sistemas"` (`CATEGORIA_SISTEMAS`) y aparecen en los listados de sus `categoriasSecundarias`. Sistemas **no** es una categoría del nav ni tiene página: su breadcrumb no lleva link.
- Cada producto guarda sus campos normalizados en `atributos`: la materia prima de filtros y comparador.

Ningún componente lee `catalog.json` directamente. **Nunca.** Todo pasa por `lib/catalog/`, con firmas asíncronas y paginadas:

```ts
getProduct(slug: string): Promise<Product | null>
listProducts(filters: ProductFilters): Promise<{ items: Product[]; total: number }>
listBrands(): Promise<Brand[]>
```

El importador **aborta sin escribir nada**, y juntando todos los ofensores, si: falta o sobra una hoja; el bloque común no es idéntico y en el mismo orden en las nueve hojas; una columna específica falta o sobra; un `sku` no llega como texto o parece fecha o notación científica; un precio llega como texto; hay un `sku` o `slug` duplicado, aunque sea entre hojas distintas; `ESPECIALES.categorias` nombra una categoría inexistente; o dos grafías de una marca («Kicker» y «KICKER») dan el mismo slug. Cualquier otra falla rechaza **solo la fila**, y el build no pasa; con filas rechazadas se escriben el CSV de registro y los reportes, pero `catalog.json` y los demás datos publicados quedan en la última importación buena, porque `catalog.json` es también la base de las alertas y del diff de precios de la corrida siguiente. Alerta si un `slug` ya publicado cambió.

### Etiquetas de los campos normalizados

`lib/catalog/labels.ts` es la **única** traducción de valores normalizados a texto para el cliente: `FIELD_LABELS` (nombre de fila, leído con `fieldLabel()` porque `medida` cambia según la categoría), `VALUE_LABELS` (campos de lista), `formatValue()` y `compareMeasures()` (medidas por magnitud, no alfabético). Hoy la usa el importador —la interfaz muestra las specs ya traducidas en `catalog.json`— y cualquier filtro o comparador por atributo que se agregue tiene que traducir desde acá (`compareMeasures()` ya existe para eso): **nunca** se escribe una segunda tabla. Consecuencia: cambiar una etiqueta ahí cambia `catalog.json` en el próximo import, no solo la interfaz. Las claves de `VALUE_LABELS` son los valores de la hoja LISTAS; un valor nuevo en LISTAS exige su traducción.

### Mantenimiento del catálogo

- Quitar un producto es activo = FALSO. NUNCA borrar la fila: rompe carritos
  guardados y la trazabilidad de pedidos enviados. Si una fila publicada
  desaparece del libro, **el importador aborta sin escribir nada**: compara
  contra `data/skus-publicados.json`, un registro versionado de todos los skus
  que alguna vez se publicaron y que solo crece (lo actualiza el propio
  importador; no se edita a mano). Antes solo avisaba contra el `catalog.json`
  ya commiteado, y quien regeneraba el catálogo en el mismo commit dejaba la
  alerta en cero — así salieron `SRX1244`, `DMH-Z6350BT` y `SLMLOCT2` en
  octubre de 2026. Slug o sku que cambió sigue siendo alerta.
- **Retirar algo que ya se borró** (o que se decide dejar ir sin devolver la
  fila): se agrega a `data/retirados.json` con sku, slug, nombre y motivo. Su
  `/producto/[slug]` responde 410 con el aviso «ya no está a la venta»
  (`proxy.ts`, `lib/catalog/retirados.ts`), el importador deja de exigir su
  fila, y si ese sku o slug reaparece en el libro aborta pidiendo quitarlo de
  ahí. Si lo sustituye otro producto, la entrada lleva `reemplazo` (el slug nuevo) y su URL redirige de forma permanente en `next.config.ts` en vez de dar 410: `SRX1244` → `SRX1244V`. Los otros dos de octubre de 2026 (`DMH-Z6350BT`, `SLMLOCT2`) dan 410. Si cambió solo el sku y el slug se queda, `reemplazo` es el mismo slug: ni redirección ni 410, y el slug puede seguir en el libro (`SPK RINGS V3` → `SPEAKER RINGS`, octubre de 2026). Es el camino de excepción: lo
  normal sigue siendo activo = FALSO.
- disponibilidad = 'agotado' es para faltantes temporales; activo = FALSO es
  para descontinuados.
- sku y slug son permanentes. Un cambio de slug exige redirección 301
  permanente en next.config, que nunca se borra.
- Agregar una categoría nueva es un cambio de código, no solo de datos:
  requiere actualizar esta lista y el nav.

---

## Sistema visual

**Ancho de diseño:** 1280 px, contenido con `margin: 0 auto`, márgenes laterales 48px.

**Responsive:** el diseño de 1280 px es la referencia y el escritorio debe verse **idéntico** al handoff. Pero la implementación **es responsive obligatoriamente** — el tráfico será mayoritariamente móvil. Las pantallas móviles no están diseñadas; al construirlas, adaptar respetando los tokens, sin inventar componentes nuevos, y consultando antes de cualquier decisión de layout que no se deduzca del escritorio.

**Color** — no hay color de acento y no debe agregarse uno sin autorización:

| Uso | Valor |
|---|---|
| Negro / texto / botones | `#0B0B0C` |
| Blanco | `#FFFFFF` |
| Fondo de sección alterna | `#F5F5F3` |
| Bordes de tarjeta | `#ECECEA` |
| Bordes de píldora | `#E4E4E0` |
| Texto secundario | `#6B6B67` |
| Texto terciario / etiquetas | `#6E6E6E` |
| Texto sobre negro | `#A1A1A6` |
| Bordes sobre negro | `#232326` |

El **texto terciario se oscureció de `#9C9C97` a `#6E6E6E`** (app/globals.css, agosto 2026) y esta tabla se quedó con el valor viejo hasta septiembre. El original daba 2.76:1 sobre blanco y 2.53:1 sobre el fondo alterno, y estas etiquetas van en 10-12 px, donde WCAG AA no hace excepción: exige 4.5:1. El valor de hoy da 5.10 y 4.67. **Al aclararlo se rompe esa cuenta** — y antes de tocar cualquier color de esta tabla, comprobar contra `app/globals.css`, que es donde vive el valor que el sitio usa de verdad.

`globals.css` trae además unos pocos tokens del handoff que esta tabla no lista (nav, píldoras de marca, «Seguir comprando», botón con contorno), cada uno con su uso anotado. Ningún componente escribe un hex a mano. El único que se apartó del handoff es `texto-terciario-sobre-negro` (`#7A7A7E`, antes `#6E6E72`): el original daba 3.87:1 sobre negro en texto de 11 px.

**Sin degradados. Sin sombras. Sin emoji.**

**Tipografía:**
- Cuerpo e interfaz: `'Helvetica Neue', Helvetica, Arial, sans-serif`
- Logotipo únicamente: **Bakbak One**
- Etiquetas en versalitas, códigos, datos: **JetBrains Mono** (11 px, `letter-spacing: 0.14em`, mayúsculas)
- Bakbak One y JetBrains Mono se sirven desde `app/fonts/` con `next/font/local` (subconjunto latino; licencias OFL en `assets/fonts/`), **no con `next/font/google`**: esa baja los archivos de Google en cada build, y cuando la red del runner de CI fallaba el build se caía. No volver a `next/font/google`.
- Titulares: peso 600, `letter-spacing` de −0.02em a −0.035em según tamaño
- Escala: 82 / 64 / 48 / 44 / 40 / 38 / 34 / 26 / 22 px

**Radios:** 999px botones y píldoras · 16px tarjetas grandes · 14px tarjetas de producto · 12px campos de formulario · 8px monograma del nav (28px) · 7px monograma del pie (24px)

**Espaciado:** secciones a `88px 48px` o `96px 48px`. Rejillas con `gap: 16px`.

**Tokens, no estilos en línea.** El handoff usa estilos en línea deliberadamente, para mover bloques entre archivos sin arrastrar CSS. Al implementar en Next.js, convertirlos a tokens de Tailwind y componentes. No introducir un CSS global a medias.

---

## El logo

El vigente es la **v3** (noviembre de 2026): `public/logos/sonoro_v3/` trae monograma y lockup, en negro y en blanco, en SVG y PNG. La v3 cambió el dibujo del monograma —ondas y carro de trazo libre, rellenos, en vez de los arcos de grosor fijo de la v2— y el lockup lo lleva; el texto del lockup y sus medidas no cambiaron. No trae wordmark suelto: nada del sitio lo usa. `public/logos/sonoro_v2/` y `public/logos/sonoro_v1/` guardan las versiones anteriores solo como archivo: nada del sitio las usa.

- **Monograma:** tres ondas sobre la silueta de un carro, en un cuadro de esquinas redondeadas (`rx` 480 de 2048). El del nav no es un archivo: `components/layout/Monogram.tsx` dibuja el mismo trazo en línea (el único `<path>` del SVG, copiado tal cual), y el cuadro lo pone el `<span>` con el token de radio. Si se toca el SVG, se vuelven a copiar los trazos. Los favicons (`app/favicon.ico` con 16, 32 y 48 px, `app/apple-icon.png`, `public/icons/`) salen del mismo SVG con el cuadro en `#0B0B0C`, rasterizados con `sharp`.
- **Lockup y wordmark:** «sonoro» en Bakbak One a 200 px y debajo «CAR AUDIO» en JetBrains Mono a **48.6 px con `letter-spacing` 12.3 px**, 1.5 veces lo de la v1. En el lockup el bloque de texto va centrado en el alto del icono. En el lockup el cuadro del monograma va en `#0B0B0C`, el negro de marca, y no en el `#000` del archivo del monograma.
- **Usos:** el pie (`SiteFooter.tsx`) y las imágenes OG (`lib/og/assets.ts`) usan el **PNG** del lockup, no el SVG. En los SVG el texto sigue siendo `<text>` con la fuente por nombre, y el navegador lo dibuja con la tipografía que tenga a mano.
- **Los PNG se generan desde los SVG** con Chromium y las dos fuentes cargadas (Bakbak One de `@fontsource/bakbak-one`, JetBrains Mono de `assets/fonts/`): lockup a 2480 × 680, wordmark a 1680 de ancho. Si se toca un SVG, se regenera su PNG; editar el PNG a mano los desincroniza.

Antes de imprenta o bordado, convertir el texto de los SVG a curvas.

---

## Rutas

```
/                                  Inicio
/catalogo                          Catálogo completo
/productos                         Productos destacados
/catalogo/[categoria]              Listado de categoría
/producto/[slug]                   Ficha de producto
/marcas                            Índice de marcas
/marcas/[marca]                    Página de una marca
/comparar                          Comparador de especificaciones
/buscar                            Resultados de búsqueda
/carrito                           Carrito → WhatsApp
/nosotros
/legal/terminos
/legal/privacidad
/legal/garantias
/chat/catalogo.json                 Catálogo del chat (estático, noindex)
/buscar/vehiculos.json              Datos del selector de vehículos (estático, noindex)
/api/chat-log                      Registro anónimo del chat (siempre 204)
/cotizador                         Cotizador privado (contraseña, noindex; no se enlaza)
```

- **Tres listados distintos, que se confunden fácil:**
  - `/catalogo` — **todo**: los productos activos de todas las categorías. Es el destino de «Ver productos» del hero y de «Ver toda la tienda →», porque quien los pulsa quiere la tienda, no una selección.
  - `/catalogo/[categoria]` — **una** categoría. Es la ruta HERMANA de `/catalogo`, no su hija en cuanto a plantilla: comparten orden, paginación y filtros, y se diferencian solo en el alcance.
  - `/productos` — solo los marcados `destacado` (hoy 72 de 320). No es el catálogo y no debe usarse como si lo fuera.
- **`/comparar` NO ranquea ni recomienda** (regla 2). Señala en qué filas los valores difieren, y eso es un hecho; decir cuál conviene es asesoría. Prohibido marcar un «ganador», ordenar por «mejor valor» o poner insignias tipo «más potente».
  - Solo compara dentro de **una misma categoría**: un subwoofer contra un cable RCA no significa nada.
  - Su estado vive en la URL (`?skus=SQ12-D2,COR-S124D`), no en `localStorage`, porque lo que le da valor es que se pueda **compartir por WhatsApp**. Quien abre un enlace ajeno ve lo del enlace y no pierde su propia selección.
  - `noindex` en la metadata, pero **NO** en el `Disallow` de `robots.ts`: un Disallow impediría que Google llegara a leer el noindex, y la URL está hecha para compartirse.
  - **El resaltado de diferencias solo cuenta filas donde TODAS las columnas traen dato.** Un hueco no es una diferencia entre productos, es un dato que el fabricante no publica. Contarlo marcaba 17 de 17.1 filas con cuatro subwoofers —el resaltado dejaba de distinguir nada— porque `specsFicha` no tiene vocabulario fijo: Bocinas usa 49 etiquetas distintas entre 106 productos y cada uno lleva de 3 a 13.
- **`/cotizador` es una herramienta interna, no una página del sitio** (§ Cotizador privado): protegida con contraseña, `noindex`, en el `Disallow` de `robots.ts`, sin enlace en el nav ni en el pie, y fuera del sitemap y de `llms.txt`. Quien la abre desde un marcador es solo Byron.
- **No existe `/checkout`.** No crearla.
- **No existe `/instalacion`.** Sonoro instala (regla 1), pero no hay página de ese servicio y no se arma una sin que el negocio defina qué dice: alcance, precios y qué separa una instalación básica de una compleja (ver Decisiones abiertas).
- Filtros y orden en **query params** (`?marca=memphis&precio_max=200000`): URL compartible por WhatsApp y rastreable por Google.
- **Los listados abren por «relevancia»:** `destacado` primero, luego precio **descendente**, desempate por `sku`. El precio descendente como criterio secundario pone el equipo antes que los accesorios sin agregar un campo al esquema — con precio ascendente, KBT abría con adaptadores RCA de Q 30 y sus subwoofers caían en la página 3. El comparador vive en `lib/catalog/orden.ts` y desempata por puntos de código, no con `localeCompare`: el orden no puede cambiar entre builds y la salida de ICU varía entre versiones. Por eso «Ver productos» de la portada (→ `/catalogo`) saca primero todos los destacados y después el resto, sin lógica aparte; `lib/catalog/destacados.test.ts` lo comprueba sobre el catálogo real.
- **El orden por defecto no se escribe en la URL.** `ORDEN_DEFECTO` (`lib/catalog/types.ts`) es el valor que `lib/catalog/href.ts` OMITE, así que `/marcas/kbt` queda limpia y `?orden=precio_asc` solo aparece cuando alguien lo pidió. El canonical excluye `orden` aparte, armándose con el mismo builder sin pasarlo. Si algún día cambia el default, se cambia esa constante — no los tres builders.
- El orden que ordena el catálogo completo no es el mismo que la «relevancia» de `/buscar`, que es un puntaje de coincidencia de TEXTO dependiente de la consulta (`SearchExperience.tsx`). Ese puntaje manda ahí; el comparador de `orden.ts` solo le rompe los empates.
- **`/marcas/[marca]` abre en el orden del catálogo**, no por relevancia: las filas como vienen del libro (hoja por hoja, fila por fila), sin ordenar. Es el valor `catalogo` de `OrdenSchema`, y `ORDEN_DEFECTO_MARCA` es el que `buildMarcaHref` omite de la URL; ahí la relevancia, si se pide, viaja como `?orden=relevancia`. «Orden del catálogo» solo aparece en el selector de marcas.
- Paginación con URLs indexables (`?page=2`), no scroll infinito.
- **El 404 de un listado lo da `proxy.ts`, no la página.** Los cuatro listados tienen `loading.tsx`, y en cuanto se dibuja el esqueleto las cabeceras ya salieron con 200: un `notFound()` en la página llega tarde y queda un soft 404. El proxy responde 404 a la categoría o marca inexistente, al filtro con un slug que no existe y a la página más allá de la última, con los conteos que el importador escribe en `data/conteos.json` (`lib/catalog/conteos.ts`). Un test compara esos conteos contra `listProducts` en cada combinación, así que cambiar cómo filtra el adaptador sin tocar los conteos rompe CI. Un listado vacío legítimo (marca sin productos en esa categoría) sí existe, con 200 y `noindex`.
- Breadcrumbs: en ficha de producto terminan en la **marca**, no en el nombre del producto (`Inicio / Subwoofers / Sonoro`). Cada segmento con página real es un link (`components/layout/Breadcrumbs.tsx`) — el último normalmente no lleva link porque es la página actual, salvo en la ficha de producto, donde ningún segmento es la página actual (termina en la marca, no en el producto) y los tres son navegables.

Las ocho categorías del nav son: Bocinas, Subwoofers, Amplificadores, Receptores, Kits, Insonorización, Ecualizadores, Accesorios.

---

## Patrones que se repiten

- **Chrome del carrusel 3D:** cada bloque anclado a su esquina, no en una barra: categoría arriba a la izquierda, contador (`2 / 9`) abajo a la izquierda, puntos y flechas abajo a la derecha. Deja libre el centro del cuadro, que es donde vive el producto. Bajo 640 px los puntos se ocultan y quedan solo las flechas.
- **Nav:** 60px de alto, borde inferior `#EDEDEB`, logo + monograma a la izquierda, categorías al centro, Marcas / Nosotros / Buscar / Carrito a la derecha. El enlace de la página actual va en `#0B0B0C` con `font-weight: 500`.
- **El nav completo colapsa bajo 1280px, no bajo 1024.** El handoff dibujó la barra con SEIS categorías (`design/index.html`); el sitio tiene ocho, y las dos extra no caben: entre 1024 y 1174px la barra se desbordaba hasta 151px y le metía scroll horizontal a la página entera. A 1280 entra con 97px de holgura y se ve idéntica al handoff, así que el breakpoint es `xl:` y no `lg:`. **Agregar una novena categoría vuelve a apretar esos 97px** — hay que medir antes, no después. Ojo: los 97 incluyen los 40 px de separación fija de la fila (`gap-10`), así que lo libre de verdad son 57. **Un enlace más en el grupo de la derecha tampoco entra:** «Vehículos» (56 px más 22 de separación) lo metía 21 px en el margen de 48 (medido en noviembre de 2026), y por eso el selector de vehículos vive en `/buscar`.
- **La búsqueda se alcanza en UN toque desde cualquier página.** Con 200+ productos es la ruta principal de navegación, no un extra. Debajo de 1280px el header compacto lleva una lupa (44×44) que va directo a `/buscar`, además de «Buscar» dentro del menú: dentro del menú solo serían dos toques, y el menú es justamente lo que colapsa en ese rango.
- **La búsqueda de `/buscar` vive entera en la URL** —consulta, categoría y cuántos «Ver más»: `/buscar?q=memphis&categoria=Amplificadores&ver=24`—, no en el estado de React (`SearchExperience.tsx`): volver atrás desde un resultado la deja igual y se puede compartir. Cada cambio REEMPLAZA la entrada de la historia (`replaceState`), así que atrás sale de `/buscar`. La página sigue prerenderizada: solo el bloque que lee la URL va en un `<Suspense>`, con la misma búsqueda vacía como fallback. No convertirla en dinámica: es la página más visitada después del inicio. **`/buscar` tiene dos pestañas, «Por producto» y «Por vehículo»** (`components/catalog/PestanasBuscar.tsx`, `lib/busqueda/pestana.ts`; diseño en `docs/superpowers/specs/2026-11-05-buscar-interfaz-design.md`). La pestaña también sale de la URL: con `vehiculo` o `por=vehiculo`, «Por vehículo»; si no, «Por producto», y una `q` gana. «Por vehículo» es el selector de vehículos (ver § Selector de vehículos), con sus parámetros propios —`vehiculo` (la marca del vehículo; `marca` ya es la del producto), `modelo`, `anio`, `version`—; sin nada elegido queda `?por=vehiculo` (`hrefVehiculo`), no `/buscar`, que la pasaría a «Por producto». Cambiar de pestaña limpia la dirección de la otra. «Buscar» del header lleva a «Por producto», con el campo.
- **La búsqueda entiende lo escrito, no decide por el cliente** (`lib/busqueda/busqueda.ts`, lógica pura con test). Cada palabra se busca en nombre, marca, código, categoría y specs, con cuatro niveles que solo bajan al siguiente si el anterior no trajo nada: *exacta* (singular o plural, y sinónimos de `lib/busqueda/sinonimos.ts` —«sub», «parlante», «radio», «lancha»—, vocabulario a mano como el de `textos.ts`); *aproximada* (perdona errores de escritura, 1 letra en palabras de 4–6 y 2 en las de 7 o más, nunca en números ni en palabras cortas); *cercana* (todo coincide menos UNA medida —`6"`, `3ch`, `1000w`, o un número suelto de hasta 20, que se lee como pulgadas— o UN rango: se muestran los de valor más cercano, el de arriba y el de abajo, y en precio todos, del más cercano al más lejano, con el aviso «Ninguno es de 6". Los más cercanos son de 5.25" y 6.5".»; también le gana a una exacta en la que todo coincide solo por las specs, y nunca dispara si algún producto cumple el dato) y *parcial* (alguna palabra, no todas). Lo que no es exacto se avisa en pantalla —«Quizá quisiste decir…», «estos coinciden con alguna palabra»—: nunca se cambian los resultados en silencio. Las medidas se llevan a una forma única (`canonizar`: `12 pulgadas`/`12in` → `12"`, `4 ohms` → `4ohm`, `1,000 watts` → `1000w`, `4 canales` → `4ch`) y los atributos del producto viajan como `claves` (`clavesDeAtributos`, calculadas en `app/buscar/page.tsx`), así que «2 ohm» o «clase d» buscan el DATO. Una medida se compara como palabra entera (`500w` no es `1500w`) y un número suelto solo cuenta en nombre o código, no en las specs. En el nombre cuenta como número entero («12» en `12"`), sin el código que lo cierra (el «6» de «PPS4-6» no es un 6), sin contar como medida el nivel de un sistema (el 6 de «Stage 6» se encuentra, pero no es 6") y sin la mitad de una ovalada: **una 6x9" no es una de 6"** (decisión del negocio, noviembre de 2026), sale con «6x9» y no lleva `pulgadas`, así que tampoco entra en «de 6 a 7 pulgadas». Dentro de un código solo cuenta un número de tres cifras o más («612» encuentra `MJM612`; «12» no), y dentro de un mismo nivel ordena primero el que coincide mejor en más palabras (`afinidad`). Una palabra que nombra la **categoría** del producto, o su sinónimo («radio» → Receptores, «bajo» → Subwoofers), pesa casi como el nombre: con «radio» las pantallas van antes que un convertidor cuya ficha dice «salidas de bocina del radio». Una palabra que algún producto trae tal cual no se corrige como error de otra («bocina» no es «bobina»). En la búsqueda *parcial*, la palabra que dice qué es el producto pesa más que el número que lo acota («pantalla 10» abre con pantallas, no con subwoofers de 10"). `lib/busqueda/consultas.test.ts` corre búsquedas típicas contra el catálogo real y comprueba la categoría o la medida de los primeros cinco: un cambio de puntaje que lo rompa no pasa. «para carro» y similares se descartan: todo el catálogo es para carro. También los verbos con que se pide («¿tenés…?», «tienen», «venden», «ocupo», «quiero», «ando buscando»): sin eso la consulta caía al nivel parcial y el chat la olvidaba. **Las palabras comunes que el catálogo no usa no se corrigen** (`PALABRAS_BIEN_ESCRITAS`, `sinonimos.ts`: «atrás», «potente», «rojo», «factura»…), que antes daban «otra», «puente», «mojo» o «altura»; se agregan las que se vean fallar. «Caja» busca «cajón». Igual «audio», «equipo(s)» y «producto(s)», y las palabras de pregunta («es», «me», «cuál», «cómo», «hay»…; `PALABRAS_VACIAS`) — «es» coincidía por pedazo de palabra con 130 productos (dentro de «Subwoofers») y «cuál es su horario» llegaba al nivel parcial con 135 resultados sin relación; «se» no, porque es un código real (P165-SE): con un filtro al lado («audio marino») daban 0 resultados porque ningún producto marino dice «audio»; solas siguen buscándose. Lo mismo «unos/unas», los posesivos («tu», «su») y «precio/costo»: «unas bocinas» (raíz «una», que traen tres accesorios) escondía las 118 bocinas y «precio menos de 1000» daba 0. **La puntuación pegada a una palabra no es de ella** (`PUNTUACION_DE_BORDE`): «bocinas para lancha?» perdía el filtro marino; el punto de «6.5» y la coma de «1,000» van adentro y se quedan. **«Quizá quisiste decir…» conserva los filtros**: `reescribir` cambia solo la palabra errada dentro de la consulta tal como llegó, así que pulsarla no suelta el «menos de 1000» ni el «marino». **Los sinónimos cortos no buscan en la marca** (`principalSinMarca`): «bluetooth» → «bt» calzaba con «KBT» y metía 74 productos. En la búsqueda *cercana* con cota exclusiva («más de 500 W») el valor justo en la cota es el más cercano: el lado de cada candidato lo decide el mismo predicado que lo eligió (`debajo`), no un `<` aparte. **Lo escrito por el cliente que se busca en una tabla (`SINONIMOS`, `USO_PALABRAS`) se lee con `Object.hasOwn`** —para SINONIMOS, `sinonimosDe()`—: `tabla[palabra] ?? []` con «constructor» o «__proto__» devuelve la función heredada y `/buscar` caía a «This page couldn't load». Mientras se teclea, un combobox (`SugerenciasBusqueda.tsx`) ofrece marcas, categorías y 5 productos; la página sin resultados (`SinResultadosBusqueda.tsx`) trae categorías o marcas cercanas y la consulta de disponibilidad por WhatsApp. Marca, medida o canales (`medida=12`, `canales=4`: un selector que sale solo si los resultados traen más de un valor), disponibilidad y orden (`orden=precio_asc|precio_desc`; el defecto no se escribe) también viven en la URL. Si la consulta pide un dato («2 ohm», «12 pulgadas», «más de 500 W», «clase d»), la línea gris de cada tarjeta abre con la spec destacada que lo trae (`specsCoincidentes`) y la completa la primera de las otras. Prohibido sumar «lo más buscado» o «te recomendamos» (regla 2).
  - **La barra de filtros** (`components/catalog/BarraFiltros.tsx`): desde 640 px, píldoras de tipo de producto, un separador, las listas (Marca, Medida o Canales, Disponibilidad, Categoría) y Ordenar a la derecha, en una línea o en las que hagan falta —las listas nativas miden su opción más larga—. Lo elegido en una lista aparece debajo como píldora que se quita con ✕ (`filtrosActivos`, `lib/busqueda/filtros-activos.ts`), más «Quitar filtros» (`SIN_FILTROS`: conserva lo escrito y el orden). La ✕ es un SVG, no el carácter: Windows lo dibuja con color. Debajo de 640 px, las píldoras van en una línea que se desliza —sin degradado: la última queda cortada en el borde— y las listas una debajo de otra, a todo el ancho y sin ✕: en dos columnas su texto se cortaba («Cualquier disponi»; decisión del negocio, noviembre de 2026). Las opciones de Ordenar son cortas («Ordenar: menor precio») para que, con tres listas, la barra entre en una línea a 1280 px. Las listas siguen siendo `<select>` nativos.
  - **Categoría y rangos son filtros, no texto** (`interpretar`, `lib/busqueda/busqueda.ts`). «Categoría» en `/buscar` es el USO del libro (carro, marino, motorsports), no las píldoras de categoría del sitio: palabras como «marino», «lancha», «utv» o «carro» (`USO_PALABRAS`, `lib/busqueda/sinonimos.ts`) filtran por el dato `uso` —un producto marino cuyo nombre no lo diga también aparece—, y un producto sin `uso` cuenta como carro. Un selector visible, «Categoría», hace lo mismo desde la URL (`?uso=marino`); si la consulta ya la nombra, el selector la muestra fija. Las comparaciones con número también filtran: «menos de Q 1,000», «hasta 3000», «más de 500 W», «de 8 a 10 pulgadas», «más de 4 canales». El rango se entiende también sin «de/entre» al frente cuando trae unidad o «Q» —«subwoofer 8 a 10 pulgadas», «500 a 1000 quetzales», «Q500-Q1000»—; con «y» sin «entre» no («8 y 10 pulgadas» pueden ser dos productos), ni sin unidad ni «Q» («500-1000»). Antes caía a la búsqueda *cercana* y avisaba «Ninguno es de 8"» aunque hubiera subwoofers de 8". Sin unidad ni «Q», un número es un precio solo de Q 50 para arriba, salvo que la consulta hable de potencia; «menos/hasta» incluyen o no el número según la palabra. Un producto sin el dato que se compara no cumple. Todo filtro que salió de lo escrito se dice en pantalla («Filtros de tu búsqueda: …»). Los números viajan ya sacados (`numerosDeAtributos`: la mayor potencia RMS, la medida en pulgadas, los canales), no `atributos` entero. La potencia en puente se busca con «puente».
- **Tres párrafos van a todo el ancho y justificados** (`text-justify hyphens-auto`; pedido del negocio, noviembre de 2026): el de presentación de `/nosotros` («Sonoro es una empresa de audio…»), el de las marcas de `/nosotros` y el de `/marcas`. Los dos últimos son el mismo texto (`TEXTO_MARCAS`, `lib/seo/textos.ts`). Ocupan toda la página, entre los márgenes de 48 px, sin tope de `max-w`: por eso los títulos que los acompañan llevan el suyo, y las flechas del carrusel de marcas de `/nosotros` van en la fila del título y no al lado del párrafo. **Los demás textos NO se justifican**: los de «Cómo trabajamos» y «Qué vendemos» y las descripciones de `/catalogo/[categoria]` se probaron justificados y se revirtieron a pedido del negocio. `hyphens-auto` parte las palabras por el idioma del documento (`<html lang="es">`), pero en columnas angostas (móvil) la justificación deja espacios anchos entre palabras.
- **Pie:** borde superior y tres grupos **apilados y centrados** en todos los anchos: logo pequeño, enlaces legales, y la línea de contacto en mono con el envío debajo. El handoff los repartía en una fila (logo a la izquierda, contacto a la derecha); se cambió a pedido del negocio el 29 de septiembre de 2026.
- **Tarjeta de producto:** foto cuadrada con 12px de margen (el handoff dibujó 200px de alto; cambiado a pedido del negocio en octubre de 2026 para no recortar las fotos y caber seis por fila), etiqueta mono con categoría o marca, nombre 15px/600 y especificación 13px gris. **Sin precio ni cuota**: se ven en la ficha y en el carrito.
- **La foto de una bocina o un subwoofer va a escala en la tarjeta** (decisión del negocio, noviembre de 2026): el cuadrado no cambia, pero la foto se achica desde el centro según la medida, para que una bocina de 4" no se vea del tamaño de un subwoofer de 15". 1 es el tamaño de siempre y es el techo. **Es UNA sola curva para las dos categorías** —una bocina de 8" y un subwoofer de 8" se ven igual de grandes—: 1" o menos (tweeters) 45 %, 3.5" 65 %, 4" 70 %, 5.25" 75 %, 6.5" 80 %, 8" 85 %, 10" 90 %, 12" 95 %, 15" o más 100 %; entre dos medidas se interpola (6.75", 4.5", un tweeter de 40 mm). **Las ovaladas (4x6", 5x7", 6x9"…) suman 10 puntos a la redonda de su clase** (noviembre de 2026): 4x6" 80 %, 5x7" 85 %, 6x9" 90 %, con 1 de techo. Antes cada categoría tenía la suya y una bocina de 6.5" (95 %) se veía mucho más grande que un subwoofer de 6.5" (80 %). **Los componentes no llevan escala** (`atributos.configuracion` `componentes-2v` o `componentes-3v`): su foto principal es el juego entero y achicarla lo dejaba más chico que una bocina sola. Sale de `escalaFotoCatalogo` (`lib/catalog/escala-foto.ts`, con test); el adaptador estático la agrega a cada producto como `escalaFoto` —no está en `catalog.json`—, y `tarjetasBuscables` y el selector de vehículos la copian porque no mandan `atributos`. La leen la tarjeta de los listados, de `/buscar` y de «Por vehículo» (`ProductCard` → `ProductImage`, prop `escala`). **La ficha, su galería, el carrito y el chat NO la usan**: ahí la foto va entera. Otras categorías no llevan escala. **La escala asume que las fotos siguen la regla de encuadre** (el producto al 80 % del lado más largo, § Pipeline de fotos): una foto que lo llena más se ve más grande que sus pares a la misma medida (la VR10 estaba al 95 % y se veía más grande que la VPAS12, de 12"; se reencuadró en noviembre de 2026, igual que las de `CVPX69` —93 % del ancho, contra 80 % de las otras 6x9" de Cerwin Vega—, `TS-W312D4` y `CVP12D4`, que además venían de 1254 px). Cambiar un porcentaje es cambiar la curva de ese archivo y su test.
- **Rejilla de tarjetas:** 1 columna en móvil, 2 desde `sm`, 4 desde `lg` y **6 desde `xl` (1280px)**, donde cada tarjeta mide ~181px. A 1024px seis bajarían de 140px y el nombre se partiría en cinco o seis líneas. `PAGE_SIZE_DEFECTO` sigue en 24, que es múltiplo de 6: cada página llena sus filas. (Con 4 columnas también.)
- **Carrusel de Destacados** (portada, `components/home/CarruselDestacados.tsx`; pedido del negocio, diciembre de 2026): pasa TODOS los productos con `destacado` = VERDADERO y activos, en **orden aleatorio**, con las mismas columnas que la rejilla (1 / 2 / 4 / 6; en móvil, una tarjeta y media para que se note que hay más). Las tarjetas las dibuja el servidor (`ProductCard`, Server Component) y el componente cliente solo las reordena y las mueve. **El azar se aplica en el navegador, después de hidratar** (`useSyncExternalStore`, `barajar.ts`): la portada es estática, y el HTML sale en orden de relevancia —lo que ven los buscadores—; barajar en el servidor daría un HTML distinto al del cliente. Su movimiento es **continuo, de derecha a izquierda, sin escalones**: todo queda quieto 5 s y luego corre a una tarjeta cada 3 s (`ESPERA_INICIAL_MS`, `MS_POR_TARJETA`), mientras esté a la vista. Para dar la vuelta sin saltos, después de la última tarjeta van 14 copias de las primeras —solo en el navegador (el HTML del servidor no las trae), `inert` y `aria-hidden`—, y al llegar a la primera copia la pista vuelve a 0 y se ve idéntica. El bucle lleva su propia posición en punto flotante (`requestAnimationFrame`): el navegador redondea `scrollLeft` y a ~1 px por cuadro el redondeo se comería el avance; si el usuario mueve la pista, sigue desde donde la dejó. **No hay scroll snap**: chocaba con el avance continuo. **Cabecera:** título y botones van en una fila a cualquier ancho, los botones a la derecha; la leyenda «Precios en quetzales, IVA incluido» va entre ambos desde `lg` y debajo del título antes (a 918 px los botones quedaban pegados al título y la leyenda encima). `e2e/destacados.spec.ts` lo mide de 375 a 1600 px. **Con el mouse encima NO se detiene** (pedido del negocio, diciembre de 2026): se detiene con un clic o un arrastre sobre la pista —el arrastre además la desliza, y el clic que lo cierra no abre el producto— y se reanuda 10 s después de soltar. Se detiene (WCAG 2.2.2) con el foco del TECLADO adentro (`:focus-visible`: un clic del mouse en una flecha no cuenta), con la pestaña oculta, 10 s después de cualquier gesto (la rueda solo cuenta si es horizontal: con la vertical se recorre la página), con el botón de pausa, y del todo con `prefers-reduced-motion` (sin movimiento no hay botón de pausa, y las flechas siguen). Las flechas ← → salen desde `sm` y mueven una página, también en bucle (`acomodar` pasa a la posición equivalente antes de moverse); en móvil se desliza con el dedo. **Al aplicarse el orden hay que devolver la pista a 0** (`useLayoutEffect`): el navegador sigue a la tarjeta que estaba a la vista y el carrusel abría ya desplazado cientos de píxeles. `e2e/destacados.spec.ts` lo prueba.
- **Ficha de producto, layout** (`app/producto/[slug]/page.tsx`, `components/media/ProductGallery.tsx`): en escritorio (`lg:`) es una rejilla de dos columnas y dos filas, centrada con ancho máximo de 1424px y márgenes de 48px. Columna izquierda de 600px: foto principal cuadrada en la fila 1 y, en la fila 2, las miniaturas cuadradas en una fila. Columna derecha: el panel de información (breadcrumbs, nombre, precio, datos, botones) en la fila 1 y el bloque de envío en la fila 2. **La fila 2 toma el alto del bloque de envío**, así que el borde inferior de la foto coincide con la línea superior de ese bloque y el de las miniaturas con la última línea («Aplican restricciones…»); las miniaturas son cuadradas con ese alto. En móvil todo se apila: **la ruta (Inicio / Subwoofers / Cerwin Vega) arriba de las fotos** (pedido del negocio, noviembre de 2026), foto, miniaturas en una fila de cuatro, información; en escritorio la ruta sigue en el panel de información. Son dos copias del mismo `<Breadcrumbs>` —la rejilla apila en el orden del documento y el panel viene después de la galería—, una `lg:hidden` y otra `hidden lg:block`, y solo la del panel emite el JSON-LD (`conJsonLd={false}` en la otra). Medido: coincide a 1600px. A 1280px el nombre ocupa tres líneas en vez de dos y la fila 1 crece unos 19px, así que el borde de la foto queda 19px sobre la línea de envío (las miniaturas y la última línea siguen alineadas). La sección negra de «Ficha técnica» usa el mismo ancho máximo.
- **Resumen de pedido** (carrito): tarjeta con borde, subtotal, envío, total en 28px, cuota, botón negro a todo el ancho, condiciones en mono al final.

### Imágenes

El placeholder es un **estado de renderizado, no un dato**:

```
imagenes: []    →  placeholder
imagenes: [..]  →  fotos
```

Nunca escribir rutas de placeholder en el catálogo. Un producto sin fotos sigue con `imagenes: []` hasta que existan archivos que le correspondan — cero cambio de código cuando lleguen.

Patrón del handoff, adoptado tal cual: rayas diagonales `repeating-linear-gradient(135deg, #EFEFEC 0 10px, #F7F7F5 10px 20px)` con etiqueta mono describiendo la foto (`FOTO — sub 12" tres cuartos`, `LOGO — Memphis`). Sobre negro: `#16161A` / `#1D1D22`. Al reemplazar por `<img>`, conservar el tamaño del contenedor.

**Las fotos de producto son cuadradas y se ven enteras, sin recortar.** Tarjeta, foto principal y miniaturas son contenedores cuadrados con fondo blanco y `object-contain` (`ProductImage`, `ProductGallery`), así que el blanco de la foto se funde con el del contenedor. Formato recomendado: **1600 × 1600 px**, fondo blanco `#FFFFFF`, **webp** (calidad 80) de hasta ~300 KB, con el producto al 80–85 % del lado más largo (≈75–80 % en piezas altas o redondas, como subwoofers y bocinas), centrado y con 7–10 % de aire por cada lado. Todas las fotos de un mismo sku con las mismas dimensiones y la misma regla de encuadre. Una foto no cuadrada también se ve entera, pero deja franjas blancas.

**Las imágenes OG se generan** con `ImageResponse`: sin ellas, cada enlace compartido por WhatsApp —el canal principal— se vería vacío. **La de una ficha lleva la foto del producto** (decisión de Byron, diciembre de 2026; `docs/superpowers/specs/2026-12-04-og-foto-producto-design.md`): a la izquierda la primera foto, entera, sobre blanco (630 × 630); a la derecha marca, nombre, precio y logo sobre negro. Sin foto —o si no se puede leer, con un aviso en el log y sin tumbar el build— sale la tarjeta negra de marca, nombre, precio y logo. **Se sirve en JPG de menos de 300 KB** (`lib/og/foto.ts`): el PNG de `ImageResponse` con una foto adentro pesa demasiado para la vista grande de WhatsApp, y por la misma razón la foto WebP se convierte antes de dibujarla. La foto se baja de su URL en Blob al compilar, no de `assets/productos/`; por eso `sharp` es dependencia y no devDependency. `e2e/og-producto.spec.ts` prueba formato, peso y paneles.

#### Fotos de la portada

Las de la sección de categorías son aparte del catálogo: ilustran la categoría, no venden un SKU. Los originales viven en `assets/fotos_pagina_de_inicio/` —**fuera de `public/`**, porque son 14 MB que no se sirven nunca— y `npm run fotos:sin-fondo` (`scripts/fotos/`) genera en `public/fotos_pagina_de_inicio/` las copias sin fondo, en WebP con transparencia y recortadas al producto, que son las que usa la página. Una foto nueva se guarda en `assets/` y se vuelve a correr ese comando.

El recorte es automático —relleno de blanco desde las orillas— salvo dos fotos con el contorno trazado A MANO en `scripts/fotos/contornos.json`, porque lo que sobra es tan claro como partes del producto y la tolerancia las mordía. `rejilla.mjs` y `zona.mjs` dibujan la foto con coordenadas encima para trazar esos contornos.

**Las fotos se piden al acercarse a la sección, no en la carga inicial** (`components/home/FotosCategoria.tsx`), y por eso ese bloque es un componente cliente: con `loading="lazy"` a secas el navegador las bajaba igual durante la carga, 280 KB que paga también quien nunca baja. Por lo mismo el canvas 3D del hero se carga cuando el navegador queda libre. Si se agrega peso a la portada, hay que medir (`lighthouserc.js` explica qué se asierta ahí y qué no).

#### Logos y orden de las marcas

Los logos originales viven en `assets/logos_marcas/` (fuera de `public/`) y `npm run fotos:logos` genera en `public/logos/marcas/<slug>.webp` las copias recortadas: los originales traen mucho margen (el de JBL es de 3840×2160). Las medidas que imprime van a `LOGOS` en `lib/catalog/marcas.ts`; un test falla si una marca del catálogo no tiene logo o archivo. **El orden de las marcas es el del negocio** —Memphis, Rockford Fosgate, Cerwin Vega, Pioneer, KBT, Focal, JBL, SoundSkins— y vive en `ORDEN_MARCAS` (mismo archivo), usado por la portada, `/marcas` y `/nosotros`; una marca nueva cae al final. Los logos llevan a `/marcas/[marca]`. **Los de Rockford Fosgate y Memphis se dibujan más grandes** en la portada y en `/marcas` (decisión del negocio, noviembre de 2026): Rockford es el más alargado (960 × 151, casi 6.4 a 1) y con el tope de ancho de los demás quedaba de ~24 px de alto; Memphis (851 × 202) se pidió también, pero un poco más chico que Rockford. `LOGOS_AMPLIADOS` (`lib/catalog/marcas.ts`) guarda el tope de alto y de ancho de cada una por lugar (`portada` y `marcas`) y `LogoMarca` lo usa cuando se le pasa `lugar`; `/nosotros` y la página de la marca quedan como estaban (la de la marca ya lo dibuja a 640 px). Rockford: 240 px en la portada (desde `xl`) y 300 en `/marcas`. Memphis, un poco menos: 200 y 260 (se probó a 240 y 300, igual que Rockford, y se pidió más chico). En la portada el tamaño crece solo cuando la caja lo permite —150 px bajo `lg`, ~190 en `lg`, el máximo desde `xl`—, porque en móvil y tableta la caja mide 156 px y un logo más ancho se salía y pisaba al vecino; en `/marcas` el tope es `min(…, 100%)` de la caja.

#### Pipeline de fotos por SKU

Las fotos fuente van en `assets/productos/` —fuera de `public/`, así no viajan en cada deployment—, con el nombre `SKU_vista.ext`:

```
SRX62_frontal.webp
SRX62_lateral.webp
ACX 165_frontal.webp     ← el sku se escribe tal cual (con su espacio interno)
```

- **Fotos que llegan en otro tamaño o encuadre** (una marca nueva, un zip del distribuidor): `node scripts/fotos/normalizar-producto.mjs <carpeta> [--salida assets/productos]` las lleva al formato de arriba —1600 × 1600, fondo blanco, producto al 80 %, webp— sin tocar los originales. Las vistas `agua`, `conectores` e `instalada`/`instalado` (primeros planos y producto instalado, donde el producto va cortado por el borde o la foto es una escena) salen a sangre, sin recorte ni margen. Avisa de las que tuvo que agrandar más de 1.5× (originales de menos de ~850 px: se ven blandas). Rockford Fosgate entró así en noviembre de 2026 (240 fotos, 60 skus). **Si las fotos traen sombra** (las de Rockford la traían, las demás marcas no): antes de normalizar, `python -I scripts/fotos/quitar-sombra.py <entrada> <salida> <modelo.onnx>` —PNG con transparencia: se queda con lo opaco; JPG: segmenta el producto con IS-Net (`isnet-general-use.onnx` de rembg, ~170 MB, que NO se versiona)—. Un método clásico (relleno por gradiente desde el borde) se probó primero y se descartó: se «fuga» hacia partes grises claras y lisas del producto (aro de una bocina, soportes plateados de un amplificador). Revisar siempre el resultado en hojas de contacto: IS-Net dejó fuera un trozo de la rejilla en cuatro frentes de bocina negra, y el script los repara ajustando una elipse; un producto nuevo con esa forma puede fallar distinto. **Para productos claros** (aluminio plateado o blanco sobre fondo blanco) IS-Net borra pedazos del producto —en los MM1024 y MM1224 se comió la base del `lateral` y el aro del `posterior` (diciembre de 2026)—: ahí va `python -I scripts/fotos/quitar-sombra-birefnet.py <entrada> <salida> <BiRefNet-general-epoch_244.onnx>` (~927 MB, también de rembg y también fuera del repo, en `herramientas/modelos`). El modelo solo decide el alfa y los píxeles del producto son los del original; un hueco rodeado de producto se rellena con el original. Entra por PNG/JPG/WebP y tarda ~30 s por foto sin GPU.
- **Formatos:** `jpg`, `jpeg`, `png`, `webp`. Cualquier otra extensión se ignora y se reporta.
- El **primer** `_` del nombre separa sku de vista — nunca ambiguo, porque `SKU_REGEX` (`lib/catalog/types.ts`) no admite `_` dentro de un sku. La vista puede traer sus propios guiones bajos (`SRX62_tres_cuartos.webp` → vista `tres_cuartos`).
- **Las fotos van en WebP desde noviembre de 2026** (`scripts/fotos/jpg-a-webp.mjs` convirtió las 394 que había, de 82.1 a 26.7 MB). El motivo no es la página —`next/image` ya servía WebP al navegador— sino Vercel: `public/productos/` viaja completo en cada deployment y llenó el Deployment Storage de la cuenta. Calidad 80, probada contra la peor foto (la fibra de carbono de la Focal, a 100 %) sin diferencia visible; el normalizador baja hasta 64 si una pasa de 300 KB. Dos fotos de escena siguen en jpg porque el WebP pesaba más (`PMX-HD9813_instalada2`, `RZR19PXP-STG6_instalado2`). Los jpg originales quedan en el historial de Git. Una foto en jpg o png sigue siendo válida: el importador acepta las cuatro extensiones.
- **Las fotos se sirven desde Vercel Blob, no desde el deployment** (noviembre de 2026; diseño y plan en `docs/superpowers/specs/2026-11-17-fotos-blob-design.md` y `docs/superpowers/plans/2026-11-17-fotos-blob.md`). `npm run fotos:subir` (`scripts/fotos/subir-blob.ts`) sube a Blob lo que falta de `assets/productos/` y escribe `data/fotos-blob.json` —archivo → `{ url, hash, bytes }`, versionado, **no se edita a mano**—. El nombre en Blob lleva el hash del contenido (`productos/<archivo>.<hash12>.<ext>`): una foto reemplazada sube con otra URL y la caché inmutable nunca sirve la vieja, la misma razón por la que los `.glb` llevan la versión en el nombre. Es idempotente: lo que ya está en el manifiesto no toca la red. **Foto nueva o reemplazada: guardarla en `assets/productos/`, correr `npm run fotos:subir` y commitear las dos cosas.** Necesita `BLOB_READ_WRITE_TOKEN` en `.env.local` (tienda Blob pública); **solo ese comando lo usa**: el build, el importador y CI no, y no va en las variables del proyecto en Vercel. Los blobs viejos no se borran solos. Solo sube lo que parece una foto (`esNombreDeFoto`, `lib/catalog/photos.ts`: «SKU_vista» con jpg, jpeg, png o webp), porque la tienda es PÚBLICA y cualquier otro archivo dejado en `assets/productos/` acabaría en una URL abierta; con la carpeta vacía y el manifiesto con entradas se niega a seguir (no vaciar el manifiesto por una unidad sin montar), y escribe el manifiesto de forma atómica. `.gitignore` ignora todo `.env*` menos `.env.example`.
- `scripts/import-catalog.ts` lee `assets/productos/` (nombres y hashes) en cada corrida de `npm run import:catalog`, arma `imagenes` por sku emparejando con `lib/catalog/photos.ts` (lógica pura, testeada en `photos.test.ts`) y toma la URL de cada foto del manifiesto (`lib/catalog/fotos-blob.ts`, puro, con test). Tres alertas, sin abortar: foto **sin subir** (no entra en `imagenes`), **cambiada** desde la última subida (sale con la URL vieja) y entrada **huérfana** del manifiesto. Como una alerta se lee poco, `lib/catalog/fotos-manifiesto.test.ts` falla si `assets/productos/` y el manifiesto no coinciden: CI no deja pasar una foto desactualizada. `next.config.ts` deriva los `remotePatterns` de `next/image` de los hosts del manifiesto. Los componentes de producto no cambian —`ProductImage`/`ProductGallery` leen `imagenes` tal cual venga—; el carrito sí: `/carrito` dibuja la foto del catálogo (`fotoPorSku`, `lib/cart/foto.ts`) y no la `imagenSnapshot`, que envejece: un carrito guardado con `/productos/…` muestra el placeholder y no una imagen rota.
- Las fotos de un mismo sku quedan **ordenadas por vista, en puntos de código** —no con `localeCompare`, para que el orden no cambie entre máquinas— (`frontal` < `lateral` < `trasera` ya cae en ese orden; escribir las vistas en minúsculas y sin acentos) — esa es la que sale ampliada por defecto en la ficha. **Las vistas que empiezan por `frontal` (`frontal`, `frontal2`) van siempre primero**, sin importar cómo ordene el resto (`cenital` o `diagonal` ordenarían antes), **salvo las que empiezan por `completo`**, que van antes que todas: un juego de componentes (`165 AS`, `165 AS3`) o un kit sale entero en la ficha y en la tarjeta. **En una bocina que no es juego de componentes la frontal va primero** aunque haya una `completo` (`SRX1`; decisión del negocio, diciembre de 2026). Entre varias `frontal…` o `completo…` manda el orden alfabético.
- Un archivo que no matchea ningún sku (typo de sku o de vista, extensión no soportada, sin `_`) **no aborta el import** — se reporta como alerta en `reports/import-errors.md`, igual que un slug que cambió. Nunca se adivina cuál sku es.
- `alt` se genera automático como `"{nombre del producto} — {vista}"`, con la vista legible (`vistaLegible`, `lib/catalog/photos.ts`): `frontal2` → «frontal 2», `frontalposterior` → «frontal y posterior», `comp` → «componentes» (las piezas que trae el producto), `compc` → «conjunto completo». El identificador del archivo no se lee tal cual en un lector de pantalla.

---

## Chatbot

El botón flotante —un círculo negro con el ícono de burbuja de 44 px que, con el puntero encima o el foco del teclado, se expande a la píldora **«Preguntar»**; la palabra siempre está en el DOM como nombre accesible— abre un panel que busca productos, responde dudas de políticas y pasa a una persona. Diseño y razones: `docs/superpowers/specs/2026-11-02-chatbot-design.md`.

- **No usa LLM.** Es guiado, por reglas, sobre la misma búsqueda de `/buscar` (`lib/busqueda/`): entiende lo mismo que ella y no inventa datos. **No asesora** (regla 2): ante «¿cuál es mejor?» responde neutro y ofrece hablar con una persona. Prohibido sumarle un «te recomendamos».
- **Contesta datos de la ficha técnica** («¿cuántos watts tiene el MJP1244?», «¿está disponible el SQ12-D2?»): el vocabulario de `lib/chat/datos.ts` traduce la pregunta a etiquetas de `specsFicha`, que viajan en `/chat/catalogo.json`. Muestra el valor publicado y nada más: nunca «sí» o «no» a «¿es de 2 ohm?» —tras un número, la unidad es un filtro de la búsqueda—, y lo que la ficha no trae se dice («el fabricante no publica…»), no se deduce.
- **Contesta qué le queda a un carro** («¿qué le queda a mi Corolla 2010?», «crv 2010», «toyota»; diseño en `docs/superpowers/specs/2026-11-06-chat-compatibilidad-design.md`). Lee marca, modelo y año escritos contra los vehículos publicados (`lib/chat/vehiculo.ts`), pide con botones lo que falta —el modelo, la generación del libro («2003–2018», no un botón por año) o la versión— y responde un resumen con `compatibilidad()`, la misma de `/buscar` (`lib/chat/respuestaVehiculo.ts`): una línea de receptores por estado, una por ubicación de bocinas («caben», «caben con accesorios», «caben con» y la pieza con enlace), `INSTALACION`, un botón por grupo que muestra hasta 5 productos y «Ver todo en Buscar». Es el único lugar donde se dice si algo cabe: las tarjetas de `/buscar` no lo dicen. Se prueba en lo que antes era recomendación o búsqueda, y en un dato solo con frase de vehículo y modelo («qué tamaño de bocina le cabe a mi Civic 2010»; «cuántos watts tiene el corolla» sigue siendo un dato); un tema («¿instalan en un Corolla?») sigue igual y «¿cuál es mejor?» sigue neutra; «qué le queda» y «cuál le queda» salieron de `RECOMENDACION`. No se prueba si el texto nombra otra categoría («amplificador para mi Corolla» busca amplificadores) o un uso que no es carro («lancha», «utv»): `excluyeVehiculo`. Un número con unidad de potencia no es el año («2000 w para civic 2008» es 2008). Un modelo cuyo nombre la búsqueda del chat encuentra como producto («Protegé», por el verbo «protege») solo cuenta con su marca o un año (`nombresAmbiguos`); uno que es solo un número («80», «911») necesita su marca (sin ella, «bocinas de 80 watts» abría «Audi 80»); y un nombre que comparten varias marcas («Lancer», «Sprinter», «Pickup») se resuelve por la marca escrita —basta una palabra larga de ella: «mercedes» por «Mercedes-Benz»—, y sin marca por el año; si ni uno ni otro lo deciden no es un carro todavía (`elegirModelo`): elegir el primero del libro respondía la compatibilidad de otro carro; «Fit» hoy no lo es. Lo mismo vale para una MARCA que es parte de un producto (`marca:<slug>` en el mismo conjunto): «Mini» está en «Convertidor SYNCLINK Mini LOC», y sin año esa marca sola no abre el flujo de vehículos. Cuando el chat pregunta «¿De qué año es tu Toyota Corolla?» deja el carro en `Estado.vehiculoPendiente`, y un año escrito después («2010», «del 2010») lo contesta (`anioSolo`); cualquier otra respuesta lo olvida. El panel baja `/buscar/vehiculos.json` (unos 25 KB con gzip desde que entró la guía completa) junto con su catálogo, en paralelo, con el mismo reintento. No ranquea (regla 2).
- **Una búsqueda de más de 5 resultados ofrece botones para acotarla** (`lib/busqueda/acotar.ts`, lógica pura con test): categoría, medida o canales, marca (en `ORDEN_MARCAS`) y precio en tres tramos por tercios, cuyos límites son precios reales de los resultados. Un grupo sale solo con dos valores o más, con hasta seis botones. Tocar uno vuelve a correr la misma búsqueda (`Estado.busqueda`) con lo acotado; los acotes se suman, uno del mismo campo reemplaza al anterior, y cualquier otra respuesta los olvida. «Ver los N» lleva a `/buscar` con lo mismo (`hrefAcotado`: el precio viaja como texto, «más de 1495 hasta 3195»). La búsqueda *parcial* no se acota. Cada fila muestra la spec que trae el dato pedido, igual que las tarjetas de `/buscar`.
- **Conversa con memoria** (`docs/superpowers/specs/2026-11-03-chat-conversacion-design.md`): `Estado` guarda la última búsqueda, lo mostrado, el producto del que se habla, el último dato preguntado y la pregunta pendiente. Un mensaje corto que modifica la búsqueda —«y de 10?», «solo Memphis», «menos de 2000», «más baratos», «los disponibles», «más», «quita los filtros»— se aplica sobre ella (`lib/chat/seguimiento.ts`); «el primero», «ese», «agrégalo» apuntan a lo mostrado (`referencia.ts`); «menos de 2000» y «al menos 2000» como seguimiento conservan si el número entra, igual que en la búsqueda directa (`minIncluye`/`maxExcluye` del acote de precio); «gracias», «¿eres un bot?», «adiós» y groserías tienen respuesta (`charla.ts`); «cómo hago un pedido» es el tema `como_pedir`, y «quiero hablar con una persona», «me pueden llamar» o lo que sea de «mi pedido» (que el chat no ve) es `contacto`, con el enlace a WhatsApp. **La regla:** siempre dice qué entendió («Cambié 12" por 10".»), y es seguimiento solo si, quitados los cambios, conectores y palabras vacías, no queda nada: «y bocinas?» es búsqueda nueva. Un tema o «adiós» borran la memoria; la charla no. Con más de 20 resultados y sin números en la consulta, pregunta la medida, los canales o la categoría. Las frases rotan con `Estado.turno`, sin azar. El chat no agrega al carrito solo: muestra la fila con su botón.
  - **El vocabulario del chat es a mano y se amplía con lo que se ve fallar** (hoja «Chat»). La charla no es solo frases enteras: una cortesía con relleno —«gracias por la ayuda», «ok gracias», «muy amable», «gracias, eso es todo», un emoji— es charla (`cortesiaConRelleno`, `charla.ts`) mientras TODAS sus palabras sean de cortesía; con una de producto («gracias, y de 10?») ya es búsqueda. Antes se buscaban como producto y terminaban en «No encontramos productos para «gracias por la ayuda»» con el botón de disponibilidad por WhatsApp. Las preguntas cortas de tienda son tema (`intencion.ts`): «contacto», «whatsapp», «ubicación» y «horario» → `contacto`; «cómo pedir», «pedido» y «cotizar» → `como_pedir`; «pago» → `cuotas`; «ayuda» y «menú» → el inicio. Las ambiguas (que también aparecen en fichas, como «bajo pedido») solo ganan solas, tras probar la búsqueda.
  - **Un modelo que la guía no trae no deja al cliente sin salida.** «toyota hilux 2010» o «isuzu dmax 2012» reconocen la marca pero no el modelo: la respuesta con la lista de modelos lleva también «¿No está tu vehículo? Escríbenos por WhatsApp.» (`responderVehiculo`), como las demás ramas.
- **Las preguntas sobre la tienda no se buscan como producto** (`lib/chat/intencion.ts`, `preguntaDeTienda`): «¿qué marcas tienen?» responde las marcas como botones, «¿qué venden?» las categorías, «tienda», «horario» o «a qué hora abren» el contacto, y factura, descuentos u ofertas —que no están definidos— «Eso te lo confirma Sonoro directamente.» con WhatsApp. Solo cuando TODAS las palabras son de la pregunta: «venden bocinas?» es una búsqueda.
- **«lo quiero», «me llevo ese» o «el segundo» sin saber a cuál** preguntan «¿Cuál de ellos?» (con varios en pantalla) o piden el producto (sin nada mostrado), sin perder la memoria (`soloApunta`, `lib/chat/referencia.ts`). Con otra cosa al lado es una búsqueda.
- **Los textos de políticas salen de `lib/politicas.ts`**, los mismos que muestran las páginas legales. No se escribe una segunda versión en el chat; lo que está en «Decisiones abiertas» no se responde.
- **Va tras `NEXT_PUBLIC_CHAT_ENABLED`** (se lee al compilar; apagada o ausente, `app/layout.tsx` no dibuja el lanzador). El JS de la portada solo carga el botón (~1 KB gzip), y lo carga **también con la bandera apagada**: el import es estático y solo se evita dibujarla; el panel, el motor y la búsqueda se bajan con `import()` al primer clic, y el catálogo con `fetch` a `/chat/catalogo.json`, estático y `noindex`.
- **No aparece en `/carrito`**: ahí el lanzador no se dibuja, pero la conversación sobrevive, porque vive en el layout y no en el panel. No se guarda entre recargas.
- **Registro anónimo** en la hoja «Chat» (`/api/chat-log`, `lib/chatLog/`): sin nombre, IP ni identificador persistente. Los dos endpoints abiertos (`/api/chat-log` y `/api/quote-log`) solo aceptan `application/json` y leen el cuerpo por trozos hasta el tope, sin cargarlo entero (`lib/quoteLog/peticion.ts`): un POST «simple» de otro sitio no puede mandar ese tipo sin preflight, y el limitador por IP no frenaba a muchos visitantes con IP distinta. Toda tira de 7 o más dígitos se enmascara dos veces, en el navegador (`lib/chat/enmascarar.ts`) y en el servidor, con espacios, puntos, paréntesis, guiones de cualquier largo (la raya «–» al pegar de un procesador de texto), barra, guion bajo, punto medio, caracteres de ancho cero o dígitos no ASCII entre ellos: /legal/privacidad promete que un teléfono escrito se oculta, y «5295–5555» se colaba (costo asumido: un rango de años de 8 dígitos como «2003-2018» también se oculta). **El Apps Script hay que volver a pegarlo a mano** (`docs/apps-script/quote-log.gs`, rama `tipo === "chat"`) en el editor de Apps Script: sin eso la hoja «Chat» no recibe nada, aunque el endpoint responda 204.
- **Canal WhatsApp: pendiente.** El motor no conoce el canal y los tipos ya lo prevén, pero el bot de WhatsApp no está construido.
- **e2e** (`e2e/chat.spec.ts`): quita WebGL e imágenes para no pelear por el procesador con el carrusel; `playwright.config.ts` limita los workers a 4 por lo mismo.

---

## Selector de vehículos

En `/buscar`, pestaña «Por vehículo»: el cliente elige marca, modelo y año (y versión, cuando ese año tiene más de un tablero de fábrica, o una sola fila que dice para qué carros es, como el Civic 2016–2018 «LX o Sport»: esa no se elige sola) y ve qué receptores y bocinas del catálogo caben, directo o con accesorios. Diseño y razones: `docs/superpowers/specs/2026-11-04-selector-vehiculos-design.md`. Vive en `/buscar` y no en una página propia porque su enlace no entraba en el nav a 1280 px (§ Patrones).

- **Es compatibilidad, no asesoría** (regla 2): que un receptor quepa en un tablero es un dato de la guía de marcos, como la impedancia de un subwoofer. El único orden propio es el estado; dentro de cada uno, `compararRelevancia`. Prohibido marcar un «ganador» o una «mejor opción».
- **El libro:** `data/source/vehiculos.xlsx`, un Google Sheets aparte del catálogo, con dos hojas. VEHICULOS lleva una fila por vehículo y generación: `marca`, `modelo`, `version`, `desde`, `hasta`, `radio_1din`, `radio_2din` (`directo`, `con marco`, `no cabe` o vacía), luego `ubicacion_N`, `medida_N`, `accesorio_N` para N = 1…4, y `revisado` (`sí`/`si`/`no`). LISTAS trae las ubicaciones (la leyenda A–P de la guía, en español, más «Adelante» y «Atrás» para cuando la guía no da la letra) y las medidas, escritas EXACTAMENTE como la `medida` de las bocinas del catálogo. Varias medidas en una ubicación van con « / » (con espacios: `7/8"` es una sola).
- **El importador** (`npm run import:vehiculos`, lógica en `scripts/vehiculos/`) corre DESPUÉS de `import:catalog` en el build, porque valida los accesorios contra `data/catalog.json`. Como el catálogo: aborta sin escribir si falta o sobra una hoja o una columna, o vienen en otro orden; rechaza la fila (reporte en `reports/vehiculos-errores.md`, el build no pasa y `data/vehiculos.json` queda en la última importación buena) por años fuera de 1940…año actual + 1, valores fuera de lista, ubicación sin medida, cruces de años del mismo modelo sin versión que los distinga, o grafías con el mismo slug. **Las filas con `revisado = no` no se publican**, y sus problemas van a «Filas sin revisar» sin frenar el build; un cruce entre una fila revisada y una del borrador se anota solo en la del borrador. **Si no queda ninguna fila publicable, aborta**: el selector no puede salir vacío.
- **Lo que baja el navegador:** `/buscar/vehiculos.json` (`app/buscar/vehiculos.json/route.ts`, estático y `noindex`, armado por `armarDatosVehiculos` en `lib/vehiculos/datos.ts`): los vehículos publicados, los receptores y bocinas activos para carro que no están agotados (lo bajo pedido sí entra), y las piezas OEMBKT60, OEMBKT69 y KSM-8 si se pueden pedir. Solo se baja con la pestaña «Por vehículo» a la vista.
- **Las reglas** (`lib/vehiculos/compatibilidad.ts`, puro con test): un receptor de 1 DIN o 2 DIN sigue su columna (`directo` → «Cabe», `con marco` → «Cabe con accesorios»; sin dato o `no cabe`, no sale). **Las dos pantallas de 9" se reconocen por su CÓDIGO** (`lib/vehiculos/especiales.ts`), no por el formato: DMH-ZS9350BT toma la mejor de las dos columnas, y DMH-AP6650BT sale siempre, sin línea de estado (su marco depende del vehículo). Cualquier otro receptor específico o flotante no sale. Una bocina cabe solo en una ubicación de su MISMA medida, por igualdad de texto: no hay equivalencias. El accesorio de la ubicación decide el estado: vacío → «Cabe»; OEMBKT60, OEMBKT69 o KSM-8 → «Cabe con» y el nombre de la pieza con enlace a su ficha (si la pieza no viaja, baja a «Cabe con accesorios»); `otro` → «Cabe con accesorios». Solo esas tres piezas se nombran. **En pantalla ningún estado lleva texto** —ni «Cabe», ni «Cabe con» y la pieza, ni «Cabe con accesorios»—: las tarjetas van solas (decisión del negocio, noviembre de 2026), y si cabe o no se pregunta en el chat. Los estados siguen decidiendo qué sale y en qué orden.
- **La DMH-A5650BT** —chasis de 1 DIN con pantalla de 2 DIN al frente— sigue con formato `1-din` en el libro (decisión del negocio, noviembre de 2026), así que sale donde cabe un 1 DIN, pero su tarjeta lleva debajo del estado «Utiliza un chasis trasero de 1-DIN, pero cuenta con una pantalla frontal de 2-DIN.» (`NOTAS_RECEPTOR`, `lib/vehiculos/textos.ts`; `especiales.test.ts` comprueba que el código existe).
- **La primera carga** (noviembre de 2026) son 72 filas transcritas de la guía AAMP 2018 para las 25 familias más comunes del parque de la SAT que la guía cubre, con `otro` en cada ubicación salvo donde la guía marca el adaptador solo para un lado. **La revisión del 5 de noviembre** (`docs/vehiculos/revision-2026-11-05.md`, fila por fila) contrastó cada medida con al menos otra fuente —autofiles, Crutchfield vía buscador, foros, piezas originales—: la guía se equivoca bastante (Accent, Elantra, Sportage, Sentra 2013+), así que una medida que dos fuentes contradicen se corrigió, una dudosa se quitó, y 66 de 74 filas quedaron con `sí`. Los marcos de 1 DIN y 2 DIN salen solo de la guía, que da un número de pieza por cada uno. El libro vive en Google Sheets como **SONORO_VEHICULOS**, junto a SONORO_CATALOGO. La guía termina en 2018 y no trae Hilux, L200, Hiace, D-Max, BT-50 ni otros modelos comunes acá: la línea «¿No está tu vehículo? Escríbenos por WhatsApp.» cubre ese hueco.
- **La guía completa** (9 de noviembre de 2026, `docs/vehiculos/guia-aamp-2026-11-09.md`): 1,187 filas más de la guía AAMP 2018, todas las de 26 marcas (todas las que trae menos RAM), publicadas **como las dice la guía, sin contrastar con otra fuente** (decisión del negocio). Las 113 filas revisadas antes mandan: de la guía solo entraron los años y modelos que el libro no tenía. La guía es una imagen de 849 px de ancho y el OCR leía mal casi un tercio de las bocinas, así que esas celdas se releyeron a ojo, fila por fila. El libro quedó en 1,300 filas, y LISTAS sumó las medidas 3", 3.5", 4x10", 8" y 10".
- **No cambian** la ficha de producto (no dice en qué vehículos cabe) ni el nav. El chat sí contesta qué le queda a un carro (§ Chatbot), sobre los mismos datos y las mismas reglas.

---

## Cotizador privado

`/cotizador`: una herramienta para que Byron arme cotizaciones para clientes con productos del catálogo y copie un mensaje de texto que pega en otro medio (WhatsApp, correo). Diseño y razones: `docs/superpowers/specs/2026-11-16-cotizador-design.md`. **No es el carrito ni un pedido**: no lleva `Ref`, no se registra en la hoja y no pasa por `/api/quote-log`.

- **Acceso.** Contraseña en `COTIZADOR_PASSWORD` (variable de servidor; mínimo 12 caracteres). **Sin definir, o más corta, la ruta responde 404:** nunca queda abierta por olvido, y la página es dinámica (`force-dynamic`) para que ese 404 no se hornee en el build. Entrar pone una cookie `cotizador` (`httpOnly`, `sameSite: strict`, `path: /cotizador`, 7 días) con la expiración firmada con la propia contraseña (`lib/cotizador/sesion.ts`): cambiarla cierra todas las sesiones. `lib/cotizador/acceso.ts` (`haySesion()`) es el único lugar que decide si hay sesión, y la página lo comprueba **antes** de consultar el catálogo: sin sesión no viaja ni un nombre de producto (`e2e/cotizador.spec.ts` lo prueba). Los intentos fallidos esperan un segundo, pero el límite real es el largo de la contraseña: no hay limitador entre instancias.
- **El mensaje** (`lib/cotizador/mensaje.ts`): una línea por producto con **cantidad, nombre, precio unitario y total de la línea** —`1x Subwoofer Champion Series 12" TS-W312D4 — Q 885.00 c/u — Q 885.00`—, y debajo solo el total (`Total: Q 3,245.00`). **El pie no lleva subtotal, línea de envío ni «Precios con IVA incluido.»** (decisión de Byron, noviembre de 2026): el precio sigue siendo con IVA, pero el mensaje ya no lo dice ni habla del envío, así que el cotizador no usa `envioGratis()`. «c/u» va siempre, también con una unidad, para no confundir unitario y total. **La casilla «Mostrar precios»** (activada de entrada) controla eso: apagada, las líneas van solo con cantidad y nombre (`1x Subwoofer … TS-W312D4`, más `· bajo pedido` si aplica), sin unitario ni total de línea, y el total del pie no cambia, así el cliente ve solo el total, útil para cotizar un paquete sin desglose (`lineaCotizacion(linea, mostrarPrecios)`). El panel de la herramienta sigue mostrando los precios de cada línea: es la vista de trabajo, no el mensaje. **La casilla «Mostrar sólo SKU»** (apagada de entrada) escribe el código del fabricante en lugar del nombre: `1x PRXE12SFT — Q 1,180.00 c/u — Q 1,180.00` en vez de `1x Cajón Power Reference singular de 12" PRXE12SFT — …`. Se combina con la de precios (las dos: `1x PRXE12SFT`), conserva `· bajo pedido` y no toca el panel de trabajo, que sigue con los nombres. **Con «Mostrar precios» encendida aparece una opción más, «Mostrar sólo precios individuales»** (apagada de entrada; con los precios apagados desaparece y no hace nada): cambia cada línea de `1x PRXE12SFT — Q 3,995.00 c/u — Q 3,995.00` a una viñeta con el precio unitario, `- PRXE12SFT — Q 3,995.00`, sin el total de la línea; con más de una unidad la viñeta conserva la cantidad y dice «c/u» (`- 2x PRX60C — Q 1,180.00 c/u`), porque sin ella el total de abajo no cuadraría con lo que se lee. Se combina con «Mostrar sólo SKU» (con ella apagada la viñeta lleva el nombre) y conserva `· bajo pedido`. Las tres casillas son las opciones de `lineaCotizacion(linea, { mostrarPrecios, soloSku, soloPrecioIndividual })`. El nombre es el del catálogo: en 308 de 327 productos ya trae el código, así que no se repite entre paréntesis (como sí hace el pedido de WhatsApp); en los demás se agrega al final. Lo bajo pedido lleva `· bajo pedido`; lo agotado no se agrega. No lleva cuota, vigencia, descuentos ni instalación: ninguna está definida por el negocio (§ Decisiones abiertas).
- **El borrador** (`lib/cotizador/borrador.ts`) guarda solo `{ sku, qty }` por línea, el nombre del cliente y las casillas de precios (`mostrarPrecios`, `soloSku` para la del SKU y `soloPrecioIndividual` para la de solo precios individuales; un borrador sin el campo se lee como «mostrar precios» y «nombre completo», y «Vaciar» las deja así), en `sessionStorage` (`sonoro:cotizador`). **Es una cotización por pestaña** (decisión de Byron, noviembre de 2026): `sessionStorage` no se comparte entre pestañas, así que se pueden tener varias `/cotizador` abiertas, cada una con la suya. Sobrevive a una recarga, pero **no a cerrar la pestaña** (en Chrome, reabrirla con Ctrl+Mayús+T la restaura; duplicarla copia la cotización). Hasta entonces era `localStorage`, que sí se comparte, y la última pestaña en guardar pisaba a las demás; el componente borra ese borrador viejo al cargar. No volver a `localStorage` sin resolver eso. Precio, nombre y disponibilidad se leen del catálogo en cada render, así que un borrador viejo nunca arrastra un precio desactualizado; un sku que ya no está a la venta se quita con aviso. No se guarda hasta haber leído lo guardado, o el estado vacío inicial lo pisaría.

## El handoff de diseño

Las nueve páginas HTML viven en `design/` como **referencia de solo lectura**. Nunca se importan, se extienden ni se copian a `app/`.

Son un prototipo visual, no una aplicación: los botones son `<span>` o `<a>` sin lógica, no hay estados de hover, foco, error ni carga, y no hay diseño móvil.

Estas páginas funcionan como PLANTILLAS, no páginas individuales:

  catalogo-subwoofers.html  → plantilla de /catalogo/[categoria], para las
                              seis categorías
  marca-memphis.html        → plantilla de /marcas/[marca], para las diez marcas
  producto-sq12-d2.html     → plantilla de /producto/[slug], para todos los SKUs

Nunca se duplica el archivo por categoría, marca o producto: se construye una
ruta dinámica con generateStaticParams.

El producto y la marca del handoff son UN CASO, no el caso general. La
plantilla no puede asumir el conteo de specs (varía de 3 a 16), qué etiquetas
existen (varían por categoría), ni cuántos productos tiene una marca. Debe
renderizar lo que traigan los datos.

`design/checkout.html` está **descartado**. Se conserva solo como referencia visual para el futuro transaccional; no se implementa nada de él.

Faltan por diseñar: carrito vacío, búsqueda sin resultados, confirmación de pedido, estados de hover y foco, y todo el móvil.

---

## Decisiones abiertas

No inventes valores para estos puntos. Si el trabajo los necesita, pregunta.

- **Instalación básica vs. compleja.** Está definido que la básica va incluida y que la compleja cuesta aparte, y que la diferencia se le comunica al comprador al cerrar el pedido. **No** está definido qué trabajos caen en cada una, cuánto cuesta la compleja, ni si eso cambia por producto o por vehículo. Hasta definirlo, el sitio dice solo lo confirmado y no promete tiempos, precios ni agenda.
- **Plazo de garantía.** Está definido el alcance (solo desperfecto de fábrica, se pierde por mal uso o instalación incorrecta) pero **no la duración**. Probablemente varíe por marca, según lo que otorgue cada fabricante. Hasta definirlo, `garantiaMeses` queda vacío y la página de garantías describe alcance y exclusiones sin plazo.
- **«Envíos gratis a todo el país»** — decidido en octubre de 2026: gratis solo con total mayor a Q 500.00, y la frase pública va con su salvedad de la regla 7 sin nombrar el monto (ver § Modelo de conversión). Si el mínimo cambia, se cambia `UMBRAL_ENVIO_GRATIS_CENTS` y el párrafo de envíos de `/legal/terminos`.
- **Redondeo de la cuota.** Este documento fija `Math.ceil` al centavo (`Q 408.34`). El handoff mostraba `Q 408.33`, que suma Q 2,449.98 en seis pagos. Si el negocio prefiere 408.33, cambiar aquí y definir que la última cuota absorbe la diferencia.
- **Datos supuestos en el handoff, todos por confirmar:** precios, conteos de producto y países de origen de las marcas. La dirección, el teléfono (+502 5295 5555, el mismo de WhatsApp), el correo (sonoro502@gmail.com) y el Instagram (sonoro.gt) ya están confirmados: viven en variables de entorno —`NEXT_PUBLIC_WHATSAPP_NUMBER`, `BUSINESS_PHONE`, `BUSINESS_WHOLESALE_PHONE` (mayoreo, en `/nosotros`), `BUSINESS_EMAIL`, `BUSINESS_INSTAGRAM` y la dirección en `BUSINESS_ADDRESS_STREET`, `BUSINESS_ADDRESS_LOCALITY`, `BUSINESS_ADDRESS_REGION`, `BUSINESS_ADDRESS_POSTAL_CODE` y `BUSINESS_ADDRESS_COUNTRY` (formato en `.env.example`)—, nunca incrustados en el código, y se muestran en el pie y en `/nosotros`. El mapa de «Visítanos» en `/nosotros` sale de otras dos: `BUSINESS_MAP_EMBED_URL` (la dirección del iframe de Google Maps, de Compartir > Insertar un mapa; solo se dibuja si empieza por `https://www.google.com/maps/embed`) y `BUSINESS_MAP_URL` (el enlace de Compartir, para «Cómo llegar →»). Una variable que falta no da error: ese dato simplemente no aparece, así que un despliegue nuevo hay que armarlo desde `.env.example`.

---

## Modelos 3D

Los nueve modelos del carrusel del home (`components/home/ProductCarousel3D.tsx`) son **iconos de categoría**, no SKUs: sin logos, sin texto legible, sin marca. Viven en `public/models/` y se generan con Blender desde `scripts/models3d_v3/`.

### Regenerar un modelo

```bash
blender --background --python-exit-code 1 --python scripts/models3d_v3/subwoofer.py
python scripts/models3d_v3/manifest.py   # los números para lib/models3d.ts
```

**Blender 4.5 LTS.** Con otra versión el script avisa, y el .glb puede salir distinto. **Siempre con `--python-exit-code 1`**: sin esa opción Blender termina con código 0 aunque el script lance una excepción, y un error de validación pasa inadvertido en una corrida por lotes. También corre con el módulo `bpy` 4.5 de pip (`python scripts/models3d_v3/subwoofer.py`), que es como se generaron los dos que no se tocaron en noviembre de 2026 (`equalizer-4`, `speaker-7`, `amplifier-5`, `subwoofer-5`, `install-kit-4`, `rca-cable-4` y `sound-deadening-5` salieron del Blender portable).

En la computadora de Byron el Blender instalado es el 5.2, que no sirve para esto. El 4.5.14 —la versión exacta de los nueve .glb— está como portable, sin instalar, en `C:\Users\byron\Sonoro\herramientas\blender-4.5.14\blender-4.5.14-windows-x64\blender.exe` (noviembre de 2026; fuera del repo). **En esa máquina ese Blender se cae al cerrarse** (`EXCEPTION_ACCESS_VIOLATION` después de «Blender quit»), con el .glb ya escrito: el código de salida sale distinto de cero aunque todo haya ido bien, así que ahí el resultado se lee en el reporte de `finalize()` —el bloque entre líneas de `=` sin ninguna línea `ERROR`— y no en el código de salida. Desde PowerShell, no desde Git Bash, que no muestra su salida.

Después de regenerar un modelo, además de lo de § Caché, hay que **volver a generar su imagen estática** (ver «Sin WebGL» más abajo).

Un script por modelo, más:

- `_common.py`: la biblioteca compartida (primitivas, paleta, sombreado, limpieza, normalización, export y **validación**).
- `screen_ui.py`: dibuja con numpy lo que muestran las pantallas encendidas (ver Convenciones).
- `manifest.py`: calcula `radius`, `height`, `displayScale`, `FRAME_RADIUS` y `FRAME_HEIGHT` desde `medidas/<id>.json`, que escribe cada export. Imprime el bloque para `lib/models3d.ts`; no lo edita.

Cada script tiene una constante `ARCHIVO = "<id>-N"`: escribe `public/models/<id>-N.glb` —el mismo nombre del campo `archivo` de `lib/models3d.ts`; ver § Caché— y reporta triángulos, medidas, aristas duras y peso. El encabezado de cada script trae el historial de correcciones de ese modelo: leerlo antes de tocar la geometría.

`scripts/models3d/` (v1) y `scripts/models3d_v2/` están **superadas**: no las uses. La v3 porta la geometría de la v1, que es la que generó los nueve modelos publicados hasta septiembre de 2026 (la v2 no generó los de bocina, subwoofer, insonorización ni RCA). La v1 no está versionada (`.gitignore`); si no la tenés en disco, no hace falta.

### Convenciones (no negociables)

- **Metros, escala real.** Nada de unidades arbitrarias.
- **Ymin = 0** y **centro XZ en (0,0)**: el modelo apoya en el piso y gira sobre su propio eje. El componente lo baja `-(height · displayScale) / 2` para centrarlo en el cuadro; si un modelo no apoya en 0, queda descolgado.
- **El NODO del glTF no lleva traslación.** No alcanza con que la malla esté centrada: si el objeto se exporta sin pasar por `normalize_object()` (lo hace `finalize()`), el nodo se lleva la posición que el objeto tenía en la escena de Blender y el modelo aparece a metros del origen. El síntoma es brutal y mudo: **el cuadro se ve vacío**, sin error en consola, porque el modelo carga bien pero queda fuera del frustum. Ya pasó una vez, con un `sound-deadening.glb` reexportado a mano cuyo nodo traía `translation: [-1.26, 2.07, -0.18]`. Verificación de un vistazo:

  ```bash
  node -e "const b=require('fs').readFileSync('public/models/X.glb');console.log(JSON.parse(b.subarray(20,20+b.readUInt32LE(12)).toString()).nodes)"
  ```

  Debe imprimir el nodo **sin** campo `translation`.
- **+Y up.** Blender es Z-up; la conversión la hace el export glTF (`export_yup=True`). No se rota la malla para eso.
- **Frente hacia −Z del glTF** (+Y de Blender), que es hacia donde mira la cámara del carrusel. Cada script declara hacia dónde construyó el frente —`finalize(obj, ARCHIVO, front="-Y")`, o `front="top"` en los drivers, que miran hacia arriba— y `finalize` gira la malla. Por eso el manifiesto ya no tiene `giroBase`.
- **Aristas duras marcadas a mano, por pieza.** Desde Blender 4.1, `bpy.ops.object.shade_auto_smooth()` agrega un modificador de nodos que sale de la biblioteca de assets; con `--background` la biblioteca no termina de cargar, el operador **no falla** y el modelo sale 100 % suavizado. Así salieron siete de los nueve modelos de la v1: caras planas abombadas, el vidrio de la pantalla como de televisor de tubo, aluminio que refleja como plástico. La v3 marca las aristas con bmesh antes de unir las piezas, con un ángulo según el tipo de pieza (`shading()` en `_common.py`), y las piezas biseladas llevan normales ponderadas por área. No volver a `shade_auto_smooth`.
- **Biseles a escala de pantalla.** En el carrusel un milímetro ocupa entre 0.4 px (móvil) y 1.2 px (escritorio): un bisel de 1 mm no se ve. Los cantos principales van con 2–4 mm.
- **`finalize()` valida y corta con error**: 0 aristas duras, nodo con traslación, sin Draco, que no apoye en z = 0, descentrado, fuera del presupuesto de triángulos o de peso, o una imagen en un modelo que no la declara.
- **Materiales de una sola cara** (backface culling): todas las piezas son sólidos cerrados. Si una pieza desaparece vista de un lado, está abierta o tiene las normales al revés: se cierra, no se vuelve a `doubleSided`.
- **Draco obligatorio** (`KHR_draco_mesh_compression` en `extensionsRequired`), nivel 6, cuantización de posición 14.
- **Sin cámaras ni luces. Materiales PBR por valores, sin texturas de imagen**, con una excepción: **las pantallas encendidas** (la de `screen` y el LCD de `head-unit`). Lo que muestran lo dibuja `screen_ui.py` en cada export —una interfaz genérica: glifos propios, barras donde iría texto, ningún logo de app ni marca— y va como textura emisiva WebP (`EXT_texture_webp`). No es un archivo del repo. **La otra excepción es el aluminio gofrado de `sound-deadening`** (noviembre de 2026): un mapa de normales de 64 × 64 en mosaico, también dibujado con numpy en cada export (`foil_normal_map` en su script, `foil_material` en `_common.py`), que pesa 0.6 KB. El script lo declara con `finalize(..., texture=True)`, que admite UNA imagen por modelo; cualquier otro modelo con una imagen hace fallar el export. **Un relieve fino y repetido sobre una superficie grande va por mapa de normales, no por geometría**: con la rejilla que admite el presupuesto de triángulos el patrón salía como ruido.
- **Una sola pieza transparente:** la tapa del portafusible del kit (`clear-plastic`, alphaMode BLEND).
- **Oclusión horneada en vértices: hoy no la usa ningún modelo** (`finalize(ao=True)`, `COLOR_0` del glTF; three lo multiplica por el color base sin tocar nada del sitio). La usó `amplifier-4` para oscurecer los valles entre las aletas de su disipador; `amplifier-5` ya no tiene aletas y la dejó. Dos cosas a saber antes de usarla en otro modelo. **Cuesta unos 2.5 bytes por vértice, y bajar la cuantización no lo reduce** (probado con 5 bits en vez de 8: 44.9 KB contra 45.0): en `amplifier-4` eran 15 KB, más de la mitad de lo que pesaba. Y **se hornea por vértice, así que hace falta un vértice donde la sombra cambia**: una cara grande sin vértices adentro no se oscurece. Por eso cada valle de aquel disipador llevaba su propio fondo, una tira de aluminio 0.3 mm sobre la tapa partida en tres tramos (el código está en el historial de git de `amplifier.py`). Los nueve scripts aceptan `--ao` y ninguno lo usa.
- 5,000–25,000 triángulos y menos de 300 KB por modelo. Los nueve suman ~472 KB (482,920 bytes y 121,734 triángulos desde `equalizer-4`, `speaker-7`, `amplifier-5`, `subwoofer-5`, `install-kit-4`, `rca-cable-4` y `sound-deadening-5`), de los que 27 KB son las dos texturas de pantalla y 0.6 KB el relieve del aluminio. **El tope que fijó el negocio es ~500 KB**: quedan unos 17 KB de margen, y llegó a rozarse (494,980 bytes con `subwoofer-5`, antes de que `amplifier-5` soltara la oclusión). Ninguno está bajo el mínimo: el que menos tiene es `screen`, con 5,412.
- Nombres de objetos y materiales en inglés, kebab-case.
- **`tube()` no queda centrado en `location`**: el anillo nace en `-depth/2` y se engrosa hacia atrás, así que sobre su eje ocupa de −1.5 a −0.5 de su largo. Para centrarlo en un punto hay que pasarle ese punto más `depth`. No se corrige en `_common.py` porque movería piezas de modelos publicados que lo usan con la posición ajustada a ojo. Se descubrió con `subwoofer-5`, donde dejó enterrados los aros de los terminales: no se veían, y como el .glb sí traía la geometría, solo apareció midiendo el archivo. El gasket del subwoofer llevaba así desde la v3, hundido en la plancha del marco.
- **Si una pieza no aparece en la captura, medir el .glb antes de sospechar del caché.** Importarlo en Blender e imprimir el radio y la altura que ocupa cada material dice en un minuto si la pieza está donde debe, enterrada dentro de otra o fuera de lugar.

### Paleta de materiales compartida

`PALETTE` en `scripts/models3d_v3/_common.py` — hex, roughness, metallic y extras:

| Material | Hex | Rough | Metal | Extras |
|---|---|---|---|---|
| `rubber` | `#0F0F10` | 0.92 | 0 | |
| `gloss-black` | `#0C0C0D` | 0.22 | 0 | clearcoat |
| `matte-black` | `#1B1B1C` | 0.72 | 0 | |
| `satin-black` | `#1F1F21` | 0.46 | 0 | |
| `textured-black` | `#2A2A2B` | 0.90 | 0 | |
| `graphite` | `#333336` | 0.50 | 0 | |
| `anodized-black` | `#2A2A2E` | 0.40 | 1 | |
| `brushed-alu` | `#B8BCC0` | 0.33 | 1 | |
| `chrome` | `#E8EAED` | 0.08 | 1 | |
| `copper` | `#B87333` | 0.30 | 1 | |
| `gold` | `#C9A34E` | 0.28 | 1 | |
| `white-plastic` | `#E4E1DA` | 0.45 | 0 | |
| `grey-paint` | `#A4A6A6` | 0.72 | 0 | |
| `clear-plastic` | `#F2F4F6` | 0.05 | 0 | alpha 0.20, clearcoat |
| `screen-glass` | `#0A0C10` | 0.05 | 0 | clearcoat |
| `display-glass` | `#05070A` | 0.04 | 0 | emisivo `#16283D`, clearcoat (sin uso hoy) |
| `accent-orange` | `#FF6A00` | 0.50 | 0 | |
| `cable-red` | `#C41E1E` | 0.34 | 0 | |
| `cable-black` | `#161617` | 0.36 | 0 | |
| `cable-blue` | `#1B4FA8` | 0.34 | 0 | |
| `cable-white` | `#E6E6E6` | 0.40 | 0 | |
| `connector-red` | `#8E0F14` | 0.25 | 0 | |
| `connector-smoke` | `#2B2B2E` | 0.25 | 0 | |
| `zip-clear` | `#D9D9D9` | 0.40 | 0 | (sin uso hoy) |

Las pantallas encendidas no usan la paleta: `display_material()` arma un vidrio negro con clearcoat y la imagen de `screen_ui.py` como emisión.

Los negros se separan por valor **y** por rugosidad (de más oscuro a más claro: `rubber`, `gloss-black`, `matte-black`, `satin-black`, `textured-black`, `graphite`). `graphite` es el polipropileno del cono de la bocina y del subwoofer: el más claro y semibrillante, para que el cono agarre una franja de brillo y no se empaste con el borde de goma ni con la tapa central. En la v1 eran tres casi iguales y los modelos negros se leían como siluetas. Con la iluminación del carrusel, la rugosidad es lo que decide si un canto agarra brillo. `anodized-black` es metálico: refleja el estudio y dibuja la forma (chasis del ecualizador).

**En la bocina y el subwoofer los terminales van girados 60° sobre el eje** (`ANG_CAMARA` en sus scripts): es hacia donde mira la cámara en la pose de reposo, medido desde +X hacia +Y de Blender (azimut 150° del carrusel). A 0° quedaban a un costado. Además, los brazos de las dos canastas van corridos medio paso (30° los seis del subwoofer, 45° los cuatro de la bocina) para que frente a la cámara caiga una ventana y no un brazo, que mirado de frente sale casi negro. Si algún día cambia `AZIMUT_REPOSO`, cambian esos ángulos.

**La estructura del subwoofer (`subwoofer-5`) sale de fotos de un 12" real**, a pedido del negocio: motor angosto bajo una cubierta lisa, canasta en cuenco con aro alto y seis brazos anchos, araña corrugada visible por las ventanas, marco con labio, surround alto, cono con cordón de costura, tapa central casi plana y un bloque de placa con cuatro postes en fila. Solo la estructura: los materiales son los de la paleta y no lleva logo, texto ni franjas de marca. Su altura sigue en 0.1652 a propósito —de ella sale `FRAME_HEIGHT`, o sea el encuadre de los nueve—: si se toca el surround o el marco, hay que volver a cuadrarla.

**La de la bocina (`speaker-5`) sale de fotos de un coaxial de 6.5" real**, con el mismo criterio: canasta de chapa estampada en cuenco con cuatro ventanas, araña visible adentro, imán más grande con la placa trasera más chica, lengüetas de pala sobre una regleta y tweeter más ancho. Pasó de 55 a 70 mm de alto: dejó de ser un plato. Como el diámetro no cambió, no cambió ningún `displayScale`, pero sí su `height` en `lib/models3d.ts`, que es con lo que el carrusel la centra. La canasta va en `brushed-alu`, como la del subwoofer: en `anodized-black` se perdía contra el imán y el marco, que es justo el negro sobre negro que tenía la bocina. Vista desde arriba la pared de la canasta mira hacia el piso oscuro y sale oscura igual; lo que la dibuja son los cantos de las ventanas. Sus brazos no son cajas sino sectores de revolución (`sector`, en el propio script), que siguen la curva del cuenco. De las fotos NO se tomaron las orejas y ranuras de montaje del marco —el historial del modelo exige un marco circular— ni la trama del cono ni la rejilla del tweeter, que costarían decenas de miles de triángulos.

**La parte de atrás de la bocina (`speaker-6`, y el terminal en `speaker-7`) sigue fotos de la bocina vista de espaldas**, a pedido del negocio («que se asemeje lo mayor posible»), y reemplaza lo que el párrafo anterior dice de la canasta, el motor y los terminales. **Canasta y pestaña son una sola chapa pintada de gris claro** (`grey-paint`, material nuevo de la paleta: en la foto es chapa pintada, y en `brushed-alu` salía casi negra porque el metal refleja el piso oscuro del estudio; la pintura se ve gris desde cualquier ángulo). Es un solo perfil de revolución —asiento sobre el motor, pared cónica, pestaña bajo el marco y un borde doblado hacia atrás— del que un único boolean recorta las cuatro ventanas (trapecios de esquinas redondeadas, con brazos de 35°), los ocho barrenos y ocho ranuras de la pestaña; `sector` ya no existe. **El marco negro del frente no cambió**: la pestaña va debajo y 1.7 mm más adentro, así que de frente la canasta asoma como una franja gris bajo el canto negro. El motor es una banda de acero bajo la canasta y, cubriendo el imán, la funda de goma con el hombro redondeado, un cordón y el labio de atrás, con la placa trasera adentro del labio; es más ancho (83 mm, antes 76). **El terminal es una regleta aislante oscura, plana y vertical, atravesada al pie de la ventana que mira a la cámara y centrada en ella**: un remache central (un ojal con el agujero cuadrado) la sujeta a un soporte que sube desde el aro de abajo de la canasta, y lleva dos lengüetas de pala —la ancha a la izquierda, la angosta a la derecha—, cada una con su pata remachada sobre la regleta y la pala colgando hacia el imán, paralela al eje, con su agujero. En `speaker-6` estaba mal leído (un bloque blanco sobre un brazo, con las lengüetas perpendiculares a la chapa) y el negocio mandó dos fotos de cerca: **antes de modelar una pieza chica a partir de una foto general, pedir o buscar la foto de cerca**. De la foto NO se tomó: la etiqueta y el relieve con la marca; **el cable del tweeter, que sale por el centro de la placa trasera, y acá esa cara es la que apoya en el piso**; y las orejas del contorno de la pestaña (el contorno sigue circular). Dos cosas que costaron: `Vector.slerp` de mathutils **normaliza** el resultado, así que no sirve para trazar un arco de radio distinto de 1 (los cortadores salían de un metro y el boolean borraba la canasta entera, sin error); y una pared cónica de un solo tramo dobla las normales en toda su altura, así que el perfil lleva un anillo cerca de cada doblez. Pesa 79.0 KB (65.6 en `speaker-5`): es el modelo que más subió, por las dos caras de la chapa y los recortes.

**La del amplificador (`amplifier-5`) también sale de fotos de uno real**: un perfil de aluminio extruido, bajo y liso —sin aletas—, con la tapa en dos paneles cóncavos y los hombros redondeados; una banda central negra de punta a punta, que es la placa central de siempre (decisión del negocio: visible, negra mate y sin logo); franjas pulidas a los lados de la banda y sobre cada hombro; tapas de extremo negras con ranuras y tornillos; entradas en una tapa y, en la otra, dos bloques de bornes con cuatro fusibles entre ellos; y una placa base que asoma por los extremos con los tornillos de montaje. El cuerpo se hace con `extrude_x` (en el propio script): una sección cerrada extruida a lo largo, que es como sale un amplificador de verdad. Bajó de 55 a 45.5 mm de alto y su radio pasó de 0.1557 a 0.1591, así que cambiaron su `displayScale`, su `radius` y su `height` en `lib/models3d.ts` (los de los otros ocho no: la referencia sigue siendo `sound-deadening`). **Las franjas pulidas de los hombros son sutiles**: franja y cuerpo son los dos metal claro, y solo las dibuja el escalón de sus cantos. En la referencia se leen porque el cuerpo es negro; acá se mantuvo el aluminio, que es la paleta del modelo. Con las superficies lisas y curvas el aluminio dejó de leerse como gris pintado, que era el problema de la versión con aletas.

Los forros de cable llevan brillo a propósito (rugosidad ~0.35): mates, los cables se leían como mangueras o plastilina.

**En el kit (`install-kit-4`) ningún tramo de cable queda en el aire**, a pedido del negocio. Cada madeja va en dos capas, como un cable enrollado a mano sobre una mesa: una espiral plana en el piso y, montadas encima, las vueltas que faltan; el cable sube por el costado de adentro, cruza la espiral en diagonal y baja al piso por afuera, así que **las dos puntas salen por el piso**. Hasta `install-kit-3` las vueltas rodeaban un hueco —cinco puestos en una elipse— y las puntas salían de la madeja a media altura (la del cable de poder, a 12.5 mm del piso) y bajaban en el aire a lo largo de 5 cm. **La altura de la capa de arriba no se dibuja, se calcula** apoyándola sobre la de abajo (`coil_path` en `install-kit.py`), y `support_gap()` mide cuánto aire queda debajo de cada tramo —hasta el piso o hasta el cable en el que descansa— y corta el export si pasa de 0.12 diámetros (hoy 0.93 mm en los cables de 9 mm y 0.36 mm en el de remoto). Se suma a las verificaciones que ya tenía el script (`audit_layout`, `path_clearance`, `bend_radii`). Dos límites a saber si se cambian las vueltas: la capa de arriba tiene que avanzar al menos dos vueltas del piso por cada vuelta propia o se monta sobre sí misma, y por eso el cable de tierra quedó en 3.4 vueltas (2 abajo y 1.4 arriba; antes 4.2) y el de poder en 5.2 (3 y 2.2); y la fracción final de `top` es el tramo en que el cable cruza la primera vuelta y baja, así que con una fracción corta ese cruce dobla demasiado cerrado y `bend_radii` lo rechaza. De paso se rehicieron los accesorios que tampoco apoyaban: los terminales de ojo llevan ojo y lengüeta planos, de chapa (el ojo era un toro), y los conectores banana tienen cuerpo —uno rojo y uno negro, el mismo código de polaridad de los cables—, collar y espiga, inclinados hasta que la punta toca el piso.

**La estructura del cable RCA (`rca-cable-4`) sale de la foto de uno real**, con el mismo criterio que el subwoofer, la bocina y el amplificador: un rollo redondo con las vueltas apoyadas, las dos puntas abiertas en Y y los cuatro machos acostados junto al rollo. Dos cosas de la foto NO se tomaron, por decisión del negocio (noviembre de 2026): **los cinchos** —el cincho ya se había quitado a pedido— y las ~5 vueltas: **quedó en 3** (2 en el piso y 1.55 encima), porque con más se leía como un rollo de varios metros. Tampoco el cable de forro único con franja: sigue siendo el par trenzado rojo y negro, que es la paleta del modelo. El rollo usa el mismo trazado en dos capas que las madejas del kit (`build_spine` en `rca-cable.py`, hermano de `coil_path`), con la envolvente del par —12 mm— como «cable». Hasta `rca-cable-3` era una pista ovalada de 2 vueltas con aire entre una y otra, y **las puntas cruzaban el rollo a 30 mm de altura con los cuatro conectores flotando**; ahora todo descansa en el piso. Donde el trenzado se desarma, la espina baja lo justo para que el conductor de abajo siga tocando el piso, y recién en los últimos 25 mm sube al eje del conector. Los conectores se rehicieron con la forma de la foto: bota lisa que se afina hacia el cable, cuerpo con la ventana ovalada de agarre, collar, casquillo y espiga; siguen en `connector-red` y `connector-smoke` con el metal en `chrome` (la foto los trae negro y gris con baño dorado). **Las puntas no quedaron en L como en la foto**: con un rollo de este tamaño la L no entra sin que los conectores se toquen, así que salen las dos hacia adelante y terminan juntas, que es la composición que ya tenía el modelo. El script corta el export si el rollo se cruza o queda en el aire, si dos conductores se muerden, o si un conector queda a menos de 5 mm de otro o del rollo. El modelo quedó más chico (radio 0.1161, antes 0.1368) y más bajo (24 mm, antes 43): su `displayScale` subió de 1.2315 a 1.3043, sin cambiar el de los otros ocho.

**En insonorización (`sound-deadening-4` y `-5`) el aluminio va gofrado y el rollo es una lámina enrollada**, a pedido del negocio. Todas las caras de aluminio de la lámina —el rollo, la lengüeta y las láminas sueltas— usan el material `embossed-foil`: los valores de `brushed-alu` más un mapa de normales de rombos abombados (14 mm de rombo). Las láminas sueltas volvieron a ser cajas de cara plana: el relieve de la de arriba era geometría (3,400 triángulos) y ahora lo da el mapa. La altura del relieve es una almohadilla (`1 − (1 − g)^2.5`, 30° de pendiente); con un perfil más puntiagudo y 38° se leía como chapa tachonada. **Las dos caras del rollo muestran la espiral de las capas** (`spiral_face`): butilo negro y, entre vuelta y vuelta, un filo de aluminio, alrededor del hueco del centro; antes eran discos negros macizos y de costado se leía un cilindro. Las vueltas se dibujan de 3.4 mm y no de los 2 mm de la lámina, porque a tamaño de carrusel 2 mm es poco más de un píxel. **El radio de este modelo hay que cuidarlo en cada cambio**, porque es el que fija `FRAME_RADIUS` y el `displayScale` de los nueve: los vértices más lejanos del eje eran los del canto de los discos viejos, y sin ellos bajaba de 0.2480 a 0.2478, lo que obliga a recalcular los nueve y a regenerar todas las imágenes estáticas. En `sound-deadening-4` se conservó para eso el aro del canto de cada disco, pero medía 54.7 mm de radio y la vuelta de afuera de la lámina, en espiral, va de 53 a 55: **en media vuelta el aro asomaba sobre el aluminio como una orilla negra**, y el negocio pidió quitarla. En `sound-deadening-5` no hay aro —en el canto queda el filo de la vuelta de afuera— y el radio se mantiene corriendo el rollo 0.5 mm hacia atrás (`ROLL_CY`). **No sostener una medida con una pieza que se ve**: si hace falta ajustar un extremo, se mueve lo que ya está. Pesa 42.1 KB (40.7 en `sound-deadening-3`).

`cable-red`, `cable-black`, `cable-blue` y `cable-white` **no son colores de acento de marca**: son código de color eléctrico (positivo, negativo, remoto) y solo aparecen en `install-kit` (cables y cuerpo de los conectores banana) y `rca-cable`. Lo mismo `accent-orange`, que marca conectores. La regla de «sin color de acento» de § Sistema visual sigue aplicando a la interfaz; estos son colores del producto representado.

### El exponente 0.65 de `displayScale`

`lib/models3d.ts` guarda un `displayScale` por modelo, y **lo calcula `scripts/models3d_v3/manifest.py`: no lo calcules a mano ni lo redondees, y no lo sustituyas por auto-fit ni por escala real.**

Entre el más chico (speaker, 165 mm) y el más grande (sound-deadening, 496 mm de diámetro al girar) hay una relación de 1 a 3. A escala real el speaker ocuparía un tercio del cuadro. Con auto-fit por modelo pasa lo contrario: speaker y subwoofer se verían idénticos pese a medir 165 y 315 mm, y el carrusel dejaría de comunicar tamaño.

`displayScale` es la **escala real elevada a 0.65**, normalizada al modelo más grande: conserva el orden de tamaños y acerca los extremos. Si alguien regenera el manifiesto sin saber del exponente, los tamaños relativos se rompen sin que nada falle ni avise.

Un modelo chico puede llevar además `ajusteVista` en `lib/models3d.ts` (hoy el `speaker`, 1.25, y el `equalizer`, 1.2): multiplica solo la escala con la que se dibuja (`escalaDeVista`), sin tocar `displayScale` ni el encuadre de cámara, que dependen del modelo más grande. No lo calcula `manifest.py`: es un ajuste a ojo, con dos límites. Uno lo vigila `lib/models3d.test.ts`: ningún modelo puede dibujarse más ancho que el más grande, o se sale del cuadro al girar. El otro es de criterio: que no altere el orden de tamaños —el ecualizador con 1.2 queda en 0.169 de radio en pantalla, todavía por debajo del subwoofer (0.185) y del amplificador (0.186)—. En escritorio cada producto llena entre 18 % y 30 % del ancho del cuadro, y RCA y kit solo 1.5–2.4 % del área (medido en noviembre de 2026): agrandarlos es una decisión del negocio, no un ajuste técnico.

`FRAME_RADIUS` (0.248) y `FRAME_HEIGHT` (0.1937) son el radio y la altura ya escalados del modelo más grande (hoy `sound-deadening`, con `displayScale` 1.0000; los valores vigentes viven en `lib/models3d.ts`), y de ahí sale el encuadre de cámara. `FRAME_RADIUS` es el radio del **cilindro** que barre el modelo al girar sobre Y — verificado midiendo los vértices de los nueve `.glb` en el navegador. Para comprobarlo no sirve `Box3.setFromObject`: transforma la caja de cada geometría en vez de sus vértices, así que sobre un modelo girado devuelve una caja inflada por la diagonal (hasta √2 de más).

### Cámara del carrusel

El usuario puede **orbitar, acercar y desplazar** el modelo, para ver el detalle del producto (hacia abajo la órbita se detiene 10° bajo el horizonte; ver § Órbita y encuadre):

| | Escritorio | Táctil |
|---|---|---|
| Orbitar | arrastre izquierdo | un dedo (tras decidir la intención) |
| Zoom | rueda del mouse | pellizco |
| Desplazar | arrastre derecho, medio o Shift | dos dedos |

#### Vista predeterminada

Tres cuartos frontal, evocando la **perspectiva caballera**: azimut 150°, 25° sobre el horizonte (polar 65°, que es como se expresa acá, desde +Y).

No es caballera estricta y no pretende serlo: la caballera es una proyección OBLICUA (cara frontal sin deformar, profundidad a 45° y a escala completa), y eso necesita una cámara ortográfica con cizalladura, no una pose. Se eligió la pose para no tener que cambiar de proyección cada vez que el usuario toma el modelo y lo suelta.

**El azimut es 150° y no 30° porque los `.glb` tienen su frente hacia −Z.** Una cámara en el cuadrante +Z los muestra de espaldas. Por lo mismo, la luz principal va en `(1.6, 2, −1.2)`: dejarla en +Z deja a contraluz justo la cara que se ve.

Hasta la v2 ese giro global no alcanzaba: cada modelo había decidido por su cuenta hacia dónde apuntaba su frente, y el manifiesto lo corregía con un `giroBase` por modelo. **Desde la v3 `finalize(front=...)` deja todos los frentes hacia −Z y `giroBase` no existe.** Si un producto aparece de espaldas, se corrige el `front` de su script y se regenera — nunca el azimut global, que movería a los nueve.

**La bocina y el subwoofer arrancan girados 45° de derecha a izquierda, y el cable RCA 45° de izquierda a derecha** (decisión del negocio, noviembre de 2026; el RCA empezó en −45° y se le giraron 90° más): `giroReposo` en `lib/models3d.ts` (−π/4, el mismo sentido del giro del ciclo), que `ProductModel3D` suma al ángulo del ciclo. No es una corrección de frente —los .glb siguen con el frente hacia −Z, y no cambian ni su nombre ni su peso—, sino la pose en la que se ven en reposo, y como el giro del ciclo es absoluto y de una vuelta exacta, cada vuelta empieza y termina en esa pose. Los vecinos que esperan su turno también la llevan. **Su imagen estática se regeneró** (`posters.mjs`); si se cambia `giroReposo` de cualquier modelo, hay que volver a correrlo, porque el test solo comprueba que el archivo exista.

Cuidado al juzgar «de frente o de espaldas» a ojo: en el ecualizador, los RCA traseros llevan aro `accent-orange` y se parecen bastante a perillas. La fila de controles reales es la de cilindros oscuros del canto frontal.

#### Encuadre: el producto no toca el chrome ni los bordes

`ZOOM_DEFECTO = 1`, o sea la vista predeterminada es exactamente el encuadre calculado — que ya es lo más grande que entra sin rozar nada. Acercarlo más recorta: el margen del encuadre es del 10%, así que por debajo de 0.9 el producto se sale. (Y ojo con leer «85% del zoom máximo» como una fracción del acercamiento: el máximo es `1/ZOOM_MIN` ≈ 2.9×, y **cualquier default por encima del 35% de eso se sale del cuadro**.)

El chrome vive en las ESQUINAS, no en barras completas, así que hay dos maneras de no tocarlo y basta con cumplir una — `useEncuadre` calcula las dos y se queda con la menos exigente:

- **A, por bandas:** usar todo el ancho y quedarse fuera de las franjas de arriba y abajo. Es la que manda en pantallas angostas, donde la etiqueta se come casi todo el ancho.
- **B, por columna:** usar todo el alto y quedarse en la columna central libre entre los bloques de las esquinas. Es la que manda en escritorio, donde el cuadro es muy ancho y el producto nunca llega a las esquinas.

Con una sola regla no alcanza: la A sola deja el producto ridículamente chico en escritorio, y la B sola es imposible de cumplir en móvil.

Las medidas del chrome (`CHROME_MOVIL`, `CHROME_SM` en `ProductCarousel3D.tsx`) son **constantes, no medidas del DOM**: medir obligaría a releer el layout en cada render, y el resultado cambiaría con el largo del nombre de cada categoría, así que el producto cambiaría de tamaño de un slide a otro. Están tomadas del caso más ancho («Kits de instalación») con aire de sobra. Si se agranda el chrome o se alarga una etiqueta, hay que subirlas.

Por lo mismo el cuadro creció en móvil (220 → 300 px): con el chrome descontado de 220 px quedaban 112 px útiles y el producto salía diminuto.

Al cambiar de producto —con las flechas, con los puntos o por el ciclo— la vista se repone a esta pose **de golpe, sin interpolar**: el deslizamiento entre slides ya está ocurriendo y un segundo movimiento encima se lee como un tirón.

**Entrada del primer producto.** Al abrir la página, el primer producto llega deslizándose de derecha a izquierda —el mismo sentido en que avanza el carrusel—, desde justo fuera de cuadro hasta el centro (`ENTRADA_MS` = 900 ms, con `easeOutCubic`: es una llegada, no un cambio de slide). Espera a que su .glb esté montado y, antes de arrancar, compila los shaders de la escena con `gl.compileAsync`. Sin eso la primera visita no tenía entrada: fuera de cuadro el modelo no se dibuja, así que sus shaders se compilaban recién al entrar, ese frame tardaba ~0.7 s en un Chromium sin caché de shaders, y la entrada —medida con el reloj de pared— ya había terminado: el producto aparecía de golpe en el centro. Al recargar se veía bien porque el navegador ya tenía los shaders en caché. Por lo mismo la entrada avanza sumando el delta de cada frame con tope (`PASO_MAX_ENTRADA_S`), no con el reloj: un frame trabado la frena en vez de saltársela. Como con `frameloop="never"` no corre ningún frame, si el carrusel no está a la vista la entrada espera a que lo esté. Parte de `entrada` (`useEncuadre`), la distancia lateral mínima que deja el modelo más grande entero fuera del frustum en la vista de reposo, y no de `gap`, que cubre el zoom más lejano y dejaría al modelo buena parte de la entrada viajando fuera de cuadro. Cualquier cambio de producto la cancela, y con `prefers-reduced-motion` no hay entrada: el producto aparece en su lugar. Los estados (`pendiente`, `compilando`, `corriendo`, `hecha`) los decide una función pura, `pasoEntrada` en `components/home/entrada.ts`, con test (`entrada.test.ts`); `CarouselCanvas.tsx` solo hace los efectos —mirar si el .glb ya se montó y lanzar `compileAsync`—.

#### El ciclo

Corre siempre mientras el carrusel esté a la vista **y su primer modelo ya esté montado** (`alModeloListo`, que avisa `Deslizador` en su primer frame con modelo), y cada producto recorre lo mismo. Sin esa condición, en un móvil lento el canvas tardaba más que la espera de 2 s y el producto entraba ya girando; pasados ~13 s sin modelo, el contador pasaba al segundo sin que el primero se hubiera visto. Si el canvas falla, el ciclo no corre nunca: el cuadro queda con la primera categoría y las flechas siguen funcionando.

```
espera-previa (2 s; 1 s si se llegó solo)  →  girando (10 s, una vuelta)  →
espera-final (1 s; 2 s si el usuario tocó el modelo)  →  siguiente producto  →  espera-previa …
```

Las esperas dependen de quién movió qué (`esperaDeFaseMs`, `ciclo.ts`): al producto al que se llega por una flecha o un punto lo esperan **2 s** antes de girar; al que entra solo, por el paso del tiempo, **1 s**; y si nadie tocó el modelo, entre que deja de girar y el cambio al siguiente pasa **1 s**. Si el usuario lo tocó, el final de esa vuelta espera 2 s. El producto que entra solo cuenta como no tocado.

Y si el usuario toma el modelo: `interactuando` → (2 s **desde que suelta**) → `volviendo` (≈0.8 s) → `girando`. O sea, primero se recuperan la vista y el zoom, y recién entonces arranca el giro.

El plan vive en `components/home/ciclo.ts` —sin React ni DOM— y tiene test (`ciclo.test.ts`) que fija el orden de las fases, los 12 s por producto sin tocar y que el giro sea exactamente una vuelta. El ángulo es **absoluto en función del tiempo**, no un acumulador: así el modelo arranca siempre en 0, termina la vuelta exacta y cambiar de producto no arrastra el ángulo del anterior. Va en negativo porque una rotación positiva sobre +Y lleva la cara frontal hacia la derecha, y el giro pedido va de derecha a izquierda. Si el usuario agarra el modelo en plena vuelta, el modelo **se queda en el ángulo que tenía** —no vuelve a 0— y al retomar el giro la vuelta arranca desde ahí (`anguloBase` en `CarouselCanvas.tsx`); cambiar de producto sí vuelve a 0.

Mientras el carrusel no está a la vista, **el tiempo de la fase no corre**, y el plazo pendiente al reanudar es lo que falta, no el plazo entero. Sin eso, tras una pausa larga el modelo aparecía clavado al final de la vuelta ~11 s. Ese tiempo sale de UN solo reloj, `RelojFase` (`ciclo.ts`, con test), que lleva la pausa adentro: de ahí leen el plazo (`useIdleReturn.ts`) y el ángulo del giro frame a frame (`CarouselCanvas.tsx`). Antes la pausa se descontaba corriendo un `faseInicio` en un efecto, llegaba un render tarde, y el canvas dibujaba uno o dos frames con la pausa encima: el modelo saltaba a su orientación inicial y volvía. No volver a pasar el tiempo como un instante de inicio. Y el canvas le pregunta al reloj por la FASE con la que se renderizó, no por «la actual»: el reloj cambia de fase antes de que ese render llegue —el canvas de three.js es otro árbol de React—, y para una fase que ya terminó devuelve lo que llevaba al terminar. Sin eso, un modelo agarrado a media vuelta saltaba al ángulo del inicio de la vuelta. Va por tipo de fase y no por un número de cambio: con un número solo se recordaba la fase anterior, y una ráfaga de rueda (varios cambios antes del render) devolvía el salto — reproducido en el navegador el 29 de septiembre de 2026. `alVolver` también mira la fase del reloj, no la renderizada. Con el foco del TECLADO dentro del carrusel (`:focus-visible`) no se pasa al producto siguiente —el giro sigue—, y el contador solo se anuncia cuando el cambio lo pidió el usuario (WCAG 2.2.2). Un clic del mouse en una flecha no cuenta: le da el foco al botón, y pausar con cualquier foco dejaba el producto nuevo sin girar hasta que se tocaba el modelo. Con `prefers-reduced-motion`, al soltar el modelo vuelve a la vista predeterminada y se queda quieto: no hay giro ni avance automáticos.

`volviendo` es la única fase sin plazo: la corta el rig cuando la interpolación llegó a destino. Un temporizador la cortaría antes o después según cuánto hubiera que desandar.

La cuenta de los 2 s **no corre mientras hay un gesto en curso**. Con un solo aviso en el `pointerdown`, un arrastre lento más largo que ese plazo se cancelaba solo a mitad de camino, y se veía como si el modelo se negara a quedarse donde uno lo dejaba.

#### El bug del riel: por qué el modelo no giraba en horizontal

Los tres slides estaban dentro de un grupo «riel» que **rotaba con el azimut de la cámara**, para que los vecinos quedaran siempre a los costados de la vista. Era un error grave: al orbitar la cámara θ, el riel giraba θ y **el modelo giraba con ella**. Los dos giros se cancelaban y el producto parecía inmóvil en horizontal. El eje vertical no se veía afectado porque el riel solo rota sobre Y — de ahí el síntoma «solo se mueve de arriba a abajo».

Lo insidioso es que **medir el azimut de la cámara no detecta este bug**: el azimut cambia perfectamente. Solo se ve comparando dos capturas del mismo modelo, y con el botón apretado, porque si la cámara alcanza a volver a reposo entre una captura y la otra salen idénticas. Ahora cada slide se coloca por POSICIÓN sobre el eje horizontal de la cámara (`right = (cos az, 0, −sen az)`), sin rotar nada.

#### Estudio sin CDN

La iluminación **no** usa `<Environment preset="studio" />`. Ese preset descarga un HDR de ~1 MB desde `raw.githack.com`: un tercero en el critical path del home, exactamente lo que se evita sirviendo el decoder de Draco en local. En su lugar el entorno se genera en la GPU con cuatro `Lightformer` y `frames={1}` (la escena de luces no se mueve, se cocina una sola vez). Cero peticiones de red — verificado: la única externa que queda en el home es Analytics.

Lo que más pesa en el resultado **no son los focos sino el entorno**, porque un material metálico no tiene color difuso propio: devuelve lo que lo rodea. El gris del ciclorama ES el gris del aluminio.

Dos perillas, en orden de importancia:

- **`<color attach="background">`** — demasiado oscuro y el producto se empasta en negro; demasiado claro y el aluminio sale lavado y plano, casi sin contraste contra el fondo claro del cuadro. Es el primer valor a revisar si algo se ve sucio o apagado.
- **El plano oscuro de abajo.** Sin él el metal refleja el mismo gris por arriba y por abajo, y sale plano: parece plástico gris, no metal. Con el piso aparece el degradado —claro arriba, oscuro abajo— que es lo que lo hace leer como metal.

El contraste lo ponen los focos, no el gris de fondo: conviene mantener el ciclorama contenido y los `Lightformer` brillantes, que es como se ilumina metal en un estudio de verdad.

**La tercera perilla es la luz cenital**, y decide cómo sale TODO lo que mira hacia arriba, no solo el metal: un negro mate refleja cerca del 4 % de ese panel. Con la cenital en 3.4 (hasta noviembre de 2026) la placa «negro mate» del amplificador salía gris medio, el cable rojo salmón y las láminas de aluminio de insonorización casi del color del fondo del cuadro, al punto de no distinguirse en móvil. Hoy está en **1.5**, y la principal subió de 2.4 a 3 para que las caras laterales conserven forma. No bajarla más: en 1.3 la bocina, que es toda negra, se empasta (cono y borde de goma dejan de separarse). Si se toca cualquiera de las tres, se vuelven a tomar las capturas y a generar las imágenes estáticas.

#### Cámara propia, sin `OrbitControls`

La cámara la maneja `Camara` en `CarouselCanvas.tsx`. Toda la vista son cinco números —azimut, polar, distancia y el punto de mira— y se recoloca desde ellos en cada frame. `useRotateGesture` no toca nada: traduce punteros y rueda a INCREMENTOS que `Camara` consume y vacía.

Se sacó `OrbitControls` porque tenía tres trampas encadenadas, todas silenciosas:

- **`enableDamping` viene en `true` en drei** (three lo trae en `false`). El delta esférico decae asintóticamente y nunca llega a cero: `update()` dispara `change` para siempre, lo que reiniciaba sin parar la cuenta de inactividad y la cámara no volvía nunca.
- **Fuerza `touch-action: none`** sobre su `domElement` cada vez que se conecta, robándole al dedo el scroll de la página.
- **Elegir rama según `(pointer: coarse)`** rompe el portátil con pantalla táctil: reporta puntero grueso, cae en la rama del dedo, y ahí un arrastre vertical del MOUSE se interpreta como scroll. La media query describe el dispositivo, no el gesto; lo que importa es el `pointerType` de cada evento.

Durante un arrastre, `pointermove` y `pointerup` se escuchan en `window`: el gesto no se corta si el cursor sale del cuadro, si React re-renderiza la capa de controles, o si `setPointerCapture` falla.

#### Zoom

**La rueda va enganchada a mano, no por `onWheel` de React.** React registra los listeners de `wheel` en la raíz como PASIVOS, y en un listener pasivo `preventDefault()` no hace nada: el zoom ocurría y la página scrolleaba al mismo tiempo. Con `{ passive: false }` sobre el contenedor, la rueda encima del carrusel hace zoom y nada más. Consecuencia asumida: con el cursor sobre el cuadro la rueda no scrollea la página; hay que salir del cuadro. Solo mientras hay canvas vivo (`onCreated`): si el contexto WebGL falla (`SinCanvasSiFalla`) o aún no carga, ni la rueda ni los gestos se arman, porque `volviendo` solo termina cuando la cámara lo avisa. Los enlaces y botones del cuadro quedan fuera del gesto y conservan su menú contextual.

El paso es **fijo, 1.5% por evento, mirando solo el signo** de `deltaY`. Escalarlo con la magnitud —lo que hace OrbitControls— salta de tope a tope en un solo tic en los mouse que mandan deltas grandes. Muchos mouse y trackpads mandan varios eventos por muesca, así que el paso tiene que ser chico.

Y el paso es solo la mitad de la historia: la cámara **no salta a la distancia nueva, la persigue** con decaimiento exponencial (`SUAVIZADO_ZOOM`, ~80 ms de constante de tiempo, calculado con el delta real para que a 120 Hz tarde lo mismo que a 60). Por eso la vista lleva dos distancias: la PEDIDA, que mueven la rueda y el regreso a reposo, y la DIBUJADA, que la sigue. Entre el paso chico y el suavizado, cada muesca se ve como movimiento continuo y no como un escalón.

#### Órbita y encuadre

El azimut no tiene tope. El polar va **desde casi el polo de arriba hasta 10° bajo el horizonte** (`POLAR_MIN` 0.05 rad, `POLAR_MAX` 100°, en `useRotateGesture.ts`).

- **Arriba, 0.05 rad (≈2.9°) de margen.** No es cosmético: en el polo exacto la dirección de vista queda paralela al vector «arriba», el producto cruz que arma la base de la cámara da cero y `lookAt` devuelve una matriz con `NaN`. No se ve un tirón, se ve el cuadro vacío.
- **Abajo, 10° bajo el horizonte** (decisión del negocio, noviembre de 2026). Hasta entonces la órbita llegaba casi al polo de abajo, y desde ahí los nueve modelos eran una silueta negra: la base solo recibe el piso oscuro del estudio. Aclarar el piso no era salida —es lo que hace que el metal se lea como metal—, así que se limitó la órbita. Con 10° se ve el canto inferior y algo de la base, de refilón. No subir ese tope sin mirar los nueve con `scripts/carrusel/vistas.mjs`, cuya toma «abajo» arrastra de más a propósito y se queda en el tope.

`distanciaPara(polar)` calcula el encuadre: de canto manda la altura del modelo, desde arriba manda su diámetro, dos veces y media más. Es el punto de partida y el destino al volver, **no una cárcel**: forzar `minDistance = maxDistance` en cada frame encuadra perfecto y anula la rueda por completo. `gap` se calcula contra la distancia máxima alcanzable —la del polo o la del zoom más lejano— o al alejarse aparecen los productos vecinos por los costados.

**Ojo con el primer frame:** el canvas todavía mide 0×0, y sin un piso en el aspecto la distancia sale infinita, con la cámara clavada en el tope lejano. `useEncuadre()` pone ese piso y `Camara` adopta la distancia buena en cuanto hay medidas reales.

### Caché: `immutable` y el nombre del archivo

`next.config.ts` sirve `/models/*` y `/draco/*` con `Cache-Control: public, max-age=31536000, immutable`.

**Consecuencia: regenerar un modelo exige cambiar el nombre del archivo.** Un navegador que ya cacheó `subwoofer.glb` con `immutable` no lo vuelve a pedir nunca — ni con recarga forzada, en varios navegadores. Si no se renombra, hay usuarios viendo la versión vieja por un año.

Por eso cada entrada de `MODELS` en `lib/models3d.ts` tiene un campo **`archivo`** aparte del id: el id (`sound-deadening`) es semántico y permanente, y el archivo lleva la versión (`sound-deadening-3.glb`). Al regenerar se sube el número en los dos lados —la constante `ARCHIVO` del script de Blender y el `archivo` del manifiesto— y nada más cambia.

**Si el modelo nuevo cambia de tamaño, cambian los NUEVE `displayScale`,** porque la normalización cuelga del más grande: se corre `manifest.py` y se copian los nueve valores y el encuadre que imprime. Al reemplazar `sound-deadening` (radio 0.2545 → 0.2482) el mayor pasó a ser `rca-cable`, y con él se recalculó todo; después se achicó el `rca-cable` (radio 0.2533 → 0.1631; hoy mide 0.1161) y la referencia volvió a ser `sound-deadening`. Si el modelo nuevo conserva radio y altura —como `equalizer-4`, que solo cambió las perillas— no cambia ningún `displayScale`: `manifest.py` imprime los mismos nueve valores y solo se actualiza `archivo`.

**El .glb viejo no se borra del repo al subir la versión** (`equalizer-3.glb`, `speaker-3.glb`, `amplifier-3.glb`, `subwoofer-3.glb`, `install-kit-3.glb`, `rca-cable-3.glb` y `sound-deadening-3.glb` siguen en `public/models/`, y las imágenes `-3.webp` de los seis últimos en `posters/`; también `subwoofer-4.glb`, `speaker-4.glb`, `speaker-5.glb`, `speaker-6.glb`, `amplifier-4.glb` y `sound-deadening-4.glb` con sus imágenes, que nunca llegaron a producción y se pueden retirar sin riesgo): una pestaña abierta antes del deploy todavía los pide. Se puede retirar más adelante, cuando Byron lo pida. La cuenta es siempre la misma:

```
displayScale_i = (diámetro_mayor / diámetro_i) ^ 0.35      // diámetro = 2 · radius
FRAME_RADIUS   = max(radius_i · displayScale_i)
FRAME_HEIGHT   = max(height_i · displayScale_i)
```

El decoder de Draco (`public/draco/`) se copia de `node_modules/three/examples/jsm/libs/draco/gltf/` y se sirve local a propósito: el CDN de Google sería un tercero en el critical path del home. `lib/models3d.ts` exporta `DRACO_DECODER_PATH` y `ProductModel3D` se lo pasa a `useGLTF`; sin ese segundo argumento drei cae al CDN.

### Sin WebGL: imagen estática

Si el navegador no puede crear un contexto WebGL 2, o el canvas se cae después (un .glb o el bloque de three que no llegan), el cuadro muestra **la imagen estática de la categoría** (`posterUrl` en `lib/models3d.ts`, `public/models/posters/<archivo del .glb>.webp`), que cambia con las flechas. Hasta noviembre de 2026 quedaba vacío para siempre. **Las imágenes NO se sirven `immutable`** (`/models/posters/*` tiene su propia regla en `next.config.ts`, 1 h en el navegador, `stale-while-revalidate`): se regeneran con el mismo nombre del .glb, y con la caché de un año quien ya las tenía veía la pose vieja (pasó con `giroReposo`, noviembre de 2026). Los .glb siguen `immutable` y siguen exigiendo cambiar el nombre.

- **WebGL se comprueba ANTES de pedir el canvas** (`hayWebGL` en `ProductCarousel3D.tsx`), no esperando a que falle: sin contexto, R3F no lanza un error que llegue a `SinCanvasSiFalla`, así que nada avisaba. De paso, quien no tiene WebGL no baja el megabyte de three.
- **Las imágenes no son renders aparte**: `node --no-warnings scripts/carrusel/posters.mjs` captura el propio carrusel en reposo, con fondo transparente y sin chrome, contra el build de producción en el puerto 3100. Coinciden con el 3D en luz, ángulo y tamaño. **Hay que volver a correrlo** cuando cambia un .glb, la luz del estudio o el encuadre; `lib/models3d.test.ts` falla si a un modelo le falta la imagen con la versión de su .glb. Las imágenes de los modelos que no cambiaron salen idénticas byte a byte, así que el diff muestra solo la nueva. **Después de generarlas hay que reiniciar el servidor de producción**: `next start` no sirve un archivo de `public/` agregado después del build, y la prueba e2e de sin WebGL falla con una imagen que no carga.
- Las nueve son **el mismo recorte central** del cuadro de escritorio (60 % del ancho, 84 % del alto): recortar cada modelo a su contorno los igualaría y se perdería la jerarquía de `displayScale`. Pesan 8–17 KB cada una, y solo se pide una, y solo sin WebGL.
- `alt` vacío a propósito: la categoría ya está escrita en el enlace de al lado, y un lector de pantalla la diría dos veces.
- **No se usa como estado de carga.** El primer producto entra deslizándose desde la derecha; una imagen quieta en el centro que desaparece para que el modelo llegue de costado se leería como un salto. Mientras baja el canvas, el cuadro sigue vacío.

### Medir antes de cambiar

`scripts/carrusel/linea-base.mjs` es la herramienta del antes/después, y mide sobre el carrusel real (el home servido por `next start` en el puerto 3100: configuración `sonoro-prod` de `.claude/launch.json`), no sobre un visor aparte:

```bash
node --no-warnings scripts/carrusel/linea-base.mjs --salida "Claude outputs/<carpeta>"
```

Saca las 27 capturas (los nueve en móvil y en escritorio, más un acercamiento), una hoja de contacto por vista, pesos, tiempo hasta el primer modelo visible y tiempo por frame. `--fases` y `--modelos` acotan la corrida.

`scripts/carrusel/vistas.mjs` completa lo que la pose de reposo no muestra: cada modelo **desde atrás, desde arriba y desde lo más abajo que deja la órbita**, con los mismos gestos que un visitante (rueda y arrastre). El cliente puede orbitar, así que un defecto en la espalda o en el canto inferior también se ve; antes de dar por bueno un modelo hay que mirarlo así. Captura con el botón apretado: al soltar, la cámara vuelve sola a la vista predeterminada.

**Desde abajo los nueve se oscurecían hasta quedar en silueta**, porque la base solo recibe el piso oscuro del estudio (medido en noviembre de 2026). Se resolvió limitando la órbita, no aclarando el piso (§ Órbita y encuadre). Para lo poco de la base que todavía se ve ayuda que tenga piezas de metal claro, como la placa trasera del imán de `speaker-4`. La salida va a `Claude outputs/`, que no se versiona. El informe de la primera corrida es `docs/modelos3d-2026-11-13.md`.

Tres cosas que costó averiguar:

- **«Primer modelo visible» se detecta mirando píxeles** de una franja del cuadro, sin tocar el sitio. El lanzador del chat es fijo en la esquina de la ventana y, con el cuadro a medio asomar, cae en esa franja: por eso la franja usa solo el 70 % central del ancho.
- **`next start` no comprime cuando el User-Agent es de un navegador** (Chrome, Firefox o Safari): el JS de la portada viaja en 1.75 MB en vez de 0.51 MB. En producción comprime Vercel, en brotli. La fase de carga pide con un User-Agent que no es de navegador para que la medición se parezca a producción; **Lighthouse en local mide sin comprimir**, así que sus tiempos son un techo.
- **El freno de CPU y de red es emulación.** En la máquina de Byron el carrusel dibuja a 4.2 ms por frame incluso con la CPU frenada 4×: ahí el costo es de GPU y no hay forma de medir un teléfono de gama media sin tener uno.

**El orden de descarga no importa** (medido, noviembre de 2026): al nacer el canvas se piden los nueve .glb a la vez y el decoder de Draco un segundo después, y parece un desperdicio, pero bajar el primer .glb y el decoder en paralelo con three, o montar los vecinos y precargar el resto recién con el primer modelo dibujado, dio 8.4–9.1 s hasta el primer modelo con red lenta, contra 8.3–8.6 s de partida y ±1 s de variación entre corridas. Lo que manda es el bloque de three (283 KB en gzip, 232 KB en brotli). No reintentar ese cambio sin una medición que diga otra cosa.

`e2e/carrusel-3d.spec.ts` prueba lo que se ve —mide los píxeles del cuadro—: la entrada del primer producto (grabando los cuadros que compone el navegador: una captura suelta tarda casi lo que dura la entrada), el cambio rápido de producto, `prefers-reduced-motion` y la imagen estática sin WebGL. Corre en serie —tres canvas por software a la vez dejaban sin procesador a las pruebas del chat— y **en un proyecto de Playwright aparte (`carrusel-3d`), que corre después de todas las demás**: al lado de ellas, la prueba del flujo crítico, que ni pasa por la portada, fallaba una de cada dos veces esperando los resultados de `/buscar`. Si se agrega otra prueba que dibuje el canvas y mida píxeles, va en ese archivo.

<!-- El bloque de abajo lo escribe `next dev` cuando lo corre un agente de IA, y lo
     reemplaza entero entre sus dos marcas. Nada propio ahí adentro: se borra. -->

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
