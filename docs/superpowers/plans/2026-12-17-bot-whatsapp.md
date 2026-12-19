# Bot de WhatsApp Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el WhatsApp de Sonoro (+502 5295 5555, en coexistencia con la app de Byron) conteste con un bot que conversa con Claude, da datos solo del catálogo, recomienda dejando la decisión al cliente y le pasa a Byron los chats que él toma o que lo necesitan.

**Architecture:** Una ruta de Next.js (`/api/whatsapp/webhook`) recibe a Meta, responde 200 y procesa en `after()`. La lógica vive en `lib/whatsappBot/`: piezas puras y probadas (lectura del webhook, dueño del chat, red de seguridad, textos), un bucle manual de Claude con herramientas que llaman a `lib/busqueda/`, `lib/catalog/` y `lib/vehiculos/`, y adaptadores inyectables para Meta, Claude y Upstash Redis. La página privada `/bot` (contraseña, como `/cotizador`) devuelve chats, pausa el bot y elige modelo y esfuerzo.

**Tech Stack:** Next.js 16.4 (App Router, `after` de `next/server`), TypeScript, `node --test`, `@anthropic-ai/sdk`, `@upstash/redis`, WhatsApp Cloud API (Graph API por `fetch`), Playwright.

**Spec:** `docs/superpowers/specs/2026-12-17-bot-whatsapp-design.md`

## Global Constraints

- Leer `CLAUDE.md` y la guía de Next.js en `node_modules/next/dist/docs/` antes de escribir código (`after`: `01-app/03-api-reference/04-functions/after.md`).
- Pruebas con `node --no-warnings --test`, imports con extensión `.ts`, como el resto de `lib/`. `npm test` y `npx tsc --noEmit` pasan al cerrar cada tarea.
- Precios solo con `formatQ` (`lib/format/precio.ts`), cuota con `lineaCuota`/`calcularCuotaCents`. Ningún formateo en línea.
- Ningún archivo lee `data/catalog.json` directo: todo por `lib/catalog/`, `lib/busqueda/`, `lib/vehiculos/`.
- Trato **de usted**. Frase de traspaso, palabra por palabra: «Lo traslado con mi superior para que continúe con usted por aquí. Le contestará en cuanto pueda.»
- Modelos permitidos: `claude-sonnet-5-5` (por defecto) y `claude-haiku-5-5`. Esfuerzos: `low` (por defecto), `medium`, `high`. Sin `fallbacks` en ningún modelo (decisión del 17 de diciembre: el respaldo de Sonnet 5.5 es Sonnet 5, que no acepta mensajes `system` a mitad de la conversación; un rechazo pasa el chat a Byron). Sin parámetro `thinking` (adaptativo por defecto) y sin `temperature`. Seguir la skill `claude-api` (TypeScript) para la forma exacta del SDK.
- Tope: **50** respuestas del bot por número por día (día de `America/Guatemala`). Historial: últimos **30** mensajes y nada de más de **30 días**. Repetidos: 1 día.
- El número de WhatsApp y todo secreto van en variables de entorno, nunca en código.
- El bot nunca inicia una conversación: solo se envía un mensaje como respuesta a un mensaje del cliente recibido en ese mismo procesamiento.
- Commits en la rama `bot-whatsapp`, por ruta, con el pie `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- **Meta reintenta el mismo mensaje** (no recibió el 200 a tiempo) → se contesta una sola vez. Prueba en Task 8.
- **El cliente escribe tres mensajes seguidos** → una sola respuesta que tiene en cuenta los tres, no tres respuestas cruzadas. Prueba en Task 8.
- **Byron escribe desde la app mientras Claude todavía está generando** → el bot no envía lo que generó (se relee el dueño antes de enviar). Prueba en Task 8.
- **El bot repite en un turno un precio que dio en un turno anterior** → no es un precio inventado; no dispara el reintento. Prueba en Task 6.
- **Números escritos distinto** (`+502 5295-5555` en la lista de prueba, `50252955555` desde Meta) → se reconocen como el mismo número. Prueba en Task 1.

---

### Task 1: Configuración, modelos y números

**Files:**
- Create: `lib/whatsappBot/config.ts`, `lib/whatsappBot/config.test.ts`
- Modify: `package.json` (dependencias), `.env.example`

**Interfaces:**
- Produces:
  - `type ModeloBot = "claude-sonnet-5-5" | "claude-haiku-5-5"`; `type EsfuerzoBot = "low" | "medium" | "high"`; `interface ConfigBot { modelo: ModeloBot; esfuerzo: EsfuerzoBot }`
  - `MODELOS_BOT: readonly { id: ModeloBot; nombre: string }[]` (`"Sonnet 5.5"`, `"Haiku 5.5"`); `ESFUERZOS_BOT: readonly { id: EsfuerzoBot; nombre: string }[]` (`"Bajo"`, `"Medio"`, `"Alto"`)
  - `configValida(valor: unknown): ConfigBot | null`
  - `configInicial(env: NodeJS.ProcessEnv): ConfigBot` (lee `WHATSAPP_BOT_MODEL`/`WHATSAPP_BOT_EFFORT`; inválido o ausente → `{ modelo: "claude-sonnet-5-5", esfuerzo: "low" }`)
  - `costoAproximado(config: ConfigBot): string` — Sonnet: `"~US$0.01–0.02 por respuesta"`; Haiku: `"~US$0.001 por respuesta"`; con `high` agrega `" (más con esfuerzo alto)"`
  - `soloDigitos(numero: string): string`
  - `interface EntornoBot { habilitado: boolean; accessToken: string; phoneNumberId: string; appSecret: string; verifyToken: string; numerosPrueba: string[] | null }`
  - `leerEntornoBot(env: NodeJS.ProcessEnv): EntornoBot | null` — `null` si falta cualquiera de `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`; `habilitado` = `WHATSAPP_BOT_ENABLED === "true"`; `numerosPrueba` = `WHATSAPP_BOT_NUMEROS_PRUEBA` separado por comas, cada uno con `soloDigitos`, vacía o ausente → `null`
  - `enListaDePrueba(numero: string, lista: string[] | null): boolean` (`null` → todos pasan)

- [ ] **Step 1: Instalar dependencias**

Run: `npm install @anthropic-ai/sdk @upstash/redis`
Expected: ambas en `dependencies` de `package.json`.

- [ ] **Step 2: Escribir las pruebas que fallan** (`lib/whatsappBot/config.test.ts`)

```ts
test("configInicial: por defecto Sonnet 5.5 con esfuerzo bajo", () => {
  assert.deepEqual(configInicial({}), { modelo: "claude-sonnet-5-5", esfuerzo: "low" });
  assert.deepEqual(configInicial({ WHATSAPP_BOT_MODEL: "claude-opus-5-5" }), { modelo: "claude-sonnet-5-5", esfuerzo: "low" });
  assert.deepEqual(configInicial({ WHATSAPP_BOT_MODEL: "claude-haiku-5-5", WHATSAPP_BOT_EFFORT: "high" }), { modelo: "claude-haiku-5-5", esfuerzo: "high" });
});
test("configValida rechaza modelos y esfuerzos fuera de la lista", () => {
  assert.equal(configValida({ modelo: "claude-opus-5-5", esfuerzo: "low" }), null);
  assert.equal(configValida({ modelo: "claude-haiku-5-5", esfuerzo: "max" }), null);
  assert.equal(configValida("x"), null);
});
test("el mismo número escrito distinto se reconoce", () => {
  const e = leerEntornoBot({ ...completo, WHATSAPP_BOT_NUMEROS_PRUEBA: "+502 5295-5555, 50211112222" })!;
  assert.deepEqual(e.numerosPrueba, ["50252955555", "50211112222"]);
  assert.equal(enListaDePrueba("50252955555", e.numerosPrueba), true);
  assert.equal(enListaDePrueba("50299998888", e.numerosPrueba), false);
  assert.equal(enListaDePrueba("50299998888", null), true);
});
test("sin una credencial no hay entorno", () => {
  assert.equal(leerEntornoBot({ ...completo, WHATSAPP_APP_SECRET: "" }), null);
});
test("costoAproximado", () => {
  assert.equal(costoAproximado({ modelo: "claude-haiku-5-5", esfuerzo: "low" }), "~US$0.001 por respuesta");
});
```

(`completo` = objeto con las cuatro credenciales y `WHATSAPP_BOT_ENABLED: "true"`.)

- [ ] **Step 3: Correr y ver que fallan** — Run: `node --no-warnings --test lib/whatsappBot/config.test.ts` → FAIL (módulo no existe).
- [ ] **Step 4: Implementar `lib/whatsappBot/config.ts`** con las firmas de arriba.
- [ ] **Step 5: Agregar a `.env.example`** un bloque «Bot de WhatsApp» con `WHATSAPP_BOT_ENABLED`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_BOT_MODEL`, `WHATSAPP_BOT_EFFORT`, `WHATSAPP_BOT_NUMEROS_PRUEBA`, `ANTHROPIC_API_KEY`, `BOT_PASSWORD`, `KV_REST_API_URL`, `KV_REST_API_TOKEN` (las de Upstash que inyecta Vercel), todas vacías y con una línea de explicación cada una; `WHATSAPP_BOT_ENABLED` aclara que apagada el webhook responde 200 y no hace nada, y `WHATSAPP_BOT_NUMEROS_PRUEBA` que mientras tenga números el bot solo contesta a esos.
- [ ] **Step 6: Correr y ver que pasan** — mismo comando → PASS.
- [ ] **Step 7: Commit** — `git add -- package.json package-lock.json .env.example lib/whatsappBot/config.ts lib/whatsappBot/config.test.ts` y `git commit -m "feat(bot): configuración, modelos y números del bot de WhatsApp" -- <esas rutas>`.

---

### Task 2: Textos del bot

**Files:**
- Create: `lib/whatsappBot/textos.ts`, `lib/whatsappBot/textos.test.ts`
- Modify: `lib/politicas.ts`

**Interfaces:**
- Produces:
  - `FRASE_TRASPASO: string` (texto de Global Constraints, exacto)
  - `INSTALACION_PROCESO: string` en `lib/politicas.ts` — borrador, **lo aprueba Byron antes de mezclar**: «${INSTALACION} Las instalaciones se realizan con cita: si usted adquiere un producto y desea que se lo instalemos, acordamos un día y una hora. Si la instalación es compleja, además del pago de los productos se da un adelanto del valor de la instalación cotizada. Sonoro solamente instala productos vendidos por Sonoro.» Para cotizar o agendar, el bot traspasa (eso lo dicen las instrucciones, no esta constante).
  - `horarioLegible(openingHours: string | undefined): string | null` — formato de `BUSINESS_OPENING_HOURS` (`Mo-Fr 09:00-18:00,Sa 09:00-13:00`) a `"Lunes a viernes de 9:00 a 18:00; sábado de 9:00 a 13:00"`; vacío o ilegible → `null`
  - `esPedidoDelCarrito(texto: string): { ref: string | null } | null` — empieza con la primera línea de `buildOrderMessage` («Hola Sonoro, quiero pedir:»); `ref` sale de la línea `Ref: SNR-XXXXX`

- [ ] **Step 1: Pruebas que fallan** (`lib/whatsappBot/textos.test.ts`)

```ts
test("horarioLegible", () => {
  assert.equal(horarioLegible("Mo-Fr 09:00-18:00,Sa 09:00-13:00"), "Lunes a viernes de 9:00 a 18:00; sábado de 9:00 a 13:00");
  assert.equal(horarioLegible(""), null);
  assert.equal(horarioLegible("cualquier cosa"), null);
});
test("reconoce el pedido del carrito con el mensaje REAL", () => {
  const texto = buildOrderMessage({ items: [item], ref: "SNR-A7K2M" });
  assert.deepEqual(esPedidoDelCarrito(texto), { ref: "SNR-A7K2M" });
});
test("los otros mensajes del sitio NO son pedido", () => {
  for (const t of [buildChatHandoffMessage(/* … */), buildProductInquiryMessage(/* … */), buildAvailabilityInquiryMessage("sub 12"), buildVehicleInquiryMessage(), "hola, quiero pedir un sub"])
    assert.equal(esPedidoDelCarrito(t), null);
});
test("la frase de traspaso no cambia", () => {
  assert.equal(FRASE_TRASPASO, "Lo traslado con mi superior para que continúe con usted por aquí. Le contestará en cuanto pueda.");
});
```

(Los mensajes se arman con las funciones de `lib/whatsapp/message.ts`, nunca copiando su texto.)

- [ ] **Step 2: Correr** — `node --no-warnings --test lib/whatsappBot/textos.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `textos.ts` y la constante en `lib/politicas.ts` (con su comentario: «texto del negocio; solo lo usa el bot de WhatsApp»).
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(bot): textos fijos, horario y detección del pedido del carrito`.

---

### Task 3: Lectura del webhook de Meta

**Files:**
- Create: `lib/whatsappBot/webhook.ts`, `lib/whatsappBot/webhook.test.ts`

**Interfaces:**
- Produces:
  - `verificarFirma(cuerpo: string, firma: string | null, appSecret: string): boolean` — `firma` es la cabecera `X-Hub-Signature-256` (`sha256=<hex>`), HMAC-SHA256 del cuerpo crudo, comparación con `timingSafeEqual`
  - `type EventoWhatsApp = { tipo: "texto"; id: string; numero: string; texto: string; ts: number } | { tipo: "no_texto"; id: string; numero: string; clase: "audio" | "imagen" | "video" | "documento" | "ubicacion" | "sticker" | "otro"; ts: number } | { tipo: "eco"; id: string; numero: string; texto: string | null; ts: number }`
  - `leerEventos(payload: unknown): EventoWhatsApp[]` — `entry[].changes[]`: `field === "messages"` → `value.messages[]` (`type` `text` → `texto` con `text.body`; `interactive` → `texto` con el título de `button_reply`/`list_reply`; `reaction` se ignora; el resto → `no_texto`); `field === "smb_message_echoes"` → `value.message_echoes[]` → `eco` con `numero` = `to` y `texto` = `text.body` si hay. `value.statuses` se ignora. `numero` siempre con `soloDigitos`, `ts` en milisegundos. Payload malformado → `[]`, nunca excepción.

- [ ] **Step 1: Pruebas que fallan**, con fixtures en el mismo archivo siguiendo la forma documentada por Meta: firma válida → `true`; cuerpo alterado, firma ausente o con otro prefijo → `false`; un texto; una respuesta de botón; un audio → `{ tipo: "no_texto", clase: "audio" }`; una imagen → `"imagen"`; un eco con texto; un `statuses` → `[]`; `leerEventos(null)`, `leerEventos({ entry: "x" })` → `[]`.
- [ ] **Step 2: Correr** → FAIL.
- [ ] **Step 3: Implementar.** Antes, comparar la forma de `smb_message_echoes` con la guía de Meta (*Onboarding WhatsApp Business app users*); si difiere, manda Meta y se ajusta el fixture.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(bot): leer y verificar el webhook de WhatsApp`.

---

### Task 4: Dueño del chat

**Files:**
- Create: `lib/whatsappBot/dueno.ts`, `lib/whatsappBot/dueno.test.ts`

**Interfaces:**
- Consumes: `esPedidoDelCarrito` (Task 2), `EventoWhatsApp` (Task 3).
- Produces:
  - `TOPE_DIARIO = 50`
  - `interface EstadoChat { dueno: "bot" | "byron"; motivo: string | null; desde: number; dia: string; respuestasHoy: number; precios: number[] }`
  - `diaGuatemala(ahora: Date): string` (`YYYY-MM-DD` en `America/Guatemala`)
  - `type Accion = "contestar" | "traspasar" | "nada"`
  - `aplicarEvento(estado: EstadoChat | null, evento: EventoWhatsApp | { tipo: "devolver" }, ahora: Date): { estado: EstadoChat; accion: Accion }`
  - `pasarAByron(estado: EstadoChat, motivo: string, ahora: Date): EstadoChat`
  - `contarRespuesta(estado: EstadoChat, ahora: Date): EstadoChat`

- [ ] **Step 1: Pruebas que fallan**, una por fila de la tabla «Quién tiene el chat» del spec:
  - `null` + texto → dueño `bot`, `contestar`.
  - `bot` + pedido del carrito → `byron`, motivo `"Pedido del carrito SNR-A7K2M"`, `traspasar`.
  - `bot` + `no_texto` audio → `byron`, motivo `"Mandó un audio"`, `nada` (imagen → `"Mandó una foto"`).
  - `bot` + eco → `byron`, motivo `"Byron escribió en el chat"`, `nada`.
  - `bot` con `respuestasHoy: 50` del mismo día + texto → `byron`, motivo `"Llegó al tope de 50 respuestas del día"`, `traspasar`; con `respuestasHoy: 50` de AYER → `contestar` (el conteo se reinicia por día de Guatemala).
  - `byron` + texto, + eco, + `no_texto` → sigue `byron`, `nada`.
  - `byron` + `devolver` → `bot`, motivo `null`, `nada` (el bot no escribe al devolver).
  - `diaGuatemala(new Date("2026-12-18T05:30:00Z"))` → `"2026-12-17"`.
- [ ] **Step 2: Correr** → FAIL.
- [ ] **Step 3: Implementar** (funciones puras, sin I/O).
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(bot): quién tiene cada chat`.

---

### Task 5: Almacén (Upstash Redis)

**Files:**
- Create: `lib/whatsappBot/almacen.ts`, `lib/whatsappBot/almacen-memoria.ts`, `lib/whatsappBot/almacen.test.ts`

**Interfaces:**
- Consumes: `EstadoChat` (Task 4), `ConfigBot`/`configValida` (Task 1).
- Produces:
  - `interface EntradaHistorial { autor: "cliente" | "bot" | "byron"; texto: string; ts: number; respondida?: boolean }`
  - `recortarHistorial(entradas: EntradaHistorial[], ahora: number): EntradaHistorial[]` — puro: quita lo de más de 30 días y deja los últimos 30
  - `interface Almacen { marcarVisto(id: string): Promise<boolean>; tomarCandado(numero: string, ms: number): Promise<boolean>; soltarCandado(numero: string): Promise<void>; leerChat(numero: string): Promise<EstadoChat | null>; guardarChat(numero: string, estado: EstadoChat): Promise<void>; leerHistorial(numero: string): Promise<EntradaHistorial[]>; guardarHistorial(numero: string, entradas: EntradaHistorial[]): Promise<void>; chatsConByron(): Promise<{ numero: string; estado: EstadoChat; ultimo: EntradaHistorial | null }[]>; leerPausa(): Promise<boolean>; ponerPausa(valor: boolean): Promise<void>; leerConfig(): Promise<ConfigBot | null>; guardarConfig(config: ConfigBot): Promise<void> }`
  - `crearAlmacenUpstash(): Almacen` (`Redis.fromEnv()`; claves y vidas de la tabla «Datos guardados» del spec; `wa:chat:<n>` 90 días, `wa:hist:<n>` 30 días, `wa:visto:<id>` 1 día con `SET NX`, candado con `SET NX PX`; el índice de chats con Byron es el set `wa:byron`, que `guardarChat` mantiene según `dueno`; `leerConfig` pasa por `configValida`)
  - `crearAlmacenMemoria(): Almacen` (para pruebas; misma semántica, sin vencimientos salvo `marcarVisto`)

- [ ] **Step 1: Pruebas que fallan** sobre `crearAlmacenMemoria()` y `recortarHistorial`: `marcarVisto` devuelve `true` la primera vez y `false` la segunda; un segundo `tomarCandado` falla hasta `soltarCandado`; `guardarChat` con dueño `byron` lo pone en `chatsConByron()` y con `bot` lo saca; `recortarHistorial` con 35 entradas deja 30, y quita una de hace 31 días.
- [ ] **Step 2: Correr** → FAIL.
- [ ] **Step 3: Implementar** las dos versiones. `guardarHistorial` siempre pasa por `recortarHistorial`.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(bot): almacén de chats en Upstash Redis`.

---

### Task 6: Herramientas sobre el catálogo y red de seguridad

**Files:**
- Create: `lib/whatsappBot/catalogo.ts`, `lib/whatsappBot/herramientas.ts`, `lib/whatsappBot/herramientas.test.ts`, `lib/whatsappBot/seguridad.ts`, `lib/whatsappBot/seguridad.test.ts`

**Interfaces:**
- Consumes: `listAllProducts`, `getProduct`, `listBrands` (`lib/catalog/index.ts`); `tarjetasBuscables` (`lib/catalog/buscables.ts`); `buscar`, `normalizar` (`lib/busqueda/busqueda.ts`); `compararRelevancia` (`lib/catalog/orden.ts`); `ordenarMarcas` (`lib/catalog/marcas.ts`); `leerVehiculos` (`lib/vehiculos/archivo.ts`); `armarDatosVehiculos`; `leerVehiculo`, `nombresAmbiguos` (`lib/chat/vehiculo.ts`); `resolverSeleccion` (`lib/vehiculos/url.ts`); `compatibilidad` (`lib/vehiculos/compatibilidad.ts`); `formatQ`, `lineaCuota`, `calcularCuotaCents`; `absoluteUrl`; `UMBRAL_ENVIO_GRATIS_CENTS`.
- Produces:
  - `interface ContextoBot { productos: ProductoBuscable[]; datosVehiculos: DatosVehiculos; ambiguos: Set<string> }`; `cargarContextoBot(): Promise<ContextoBot>` (memoizada por proceso)
  - `HERRAMIENTAS: Anthropic.Tool[]` — `buscar_productos { consulta: string; categoria: string | null; marca: string | null; uso: "carro" | "marino" | "motorsports" | null; precio_max_q: number | null; solo_disponibles: boolean | null }`, `ver_producto { sku: string }`, `listar_marcas { categoria: string | null }`, `compatibilidad_vehiculo { texto: string }`, `pasar_a_byron { motivo: string }`; todas con `strict: true`, `additionalProperties: false` y todos los campos en `required` (los opcionales como `null`)
  - `ejecutarHerramienta(nombre: string, input: unknown, ctx: ContextoBot): Promise<{ resultado: string; precios: number[] }>` — `resultado` es JSON legible para el modelo; `precios` son los centavos que el resultado muestra (precio, precio antes y cuota de cada producto). Nombre desconocido o input inválido → `resultado` con `{ "error": … }` y `precios: []`. `pasar_a_byron` no pasa por aquí (lo maneja el agente).
  - En `buscar_productos`: filtra por categoría, marca, uso y precio ANTES de `buscar`, excluye agotados de la lista ofrecida (salvo que la consulta sea un código exacto), devuelve hasta 10 con `{ sku, nombre, marca, categoria, precio, precioAntes?, cuota, disponibilidad, destacadas, url }` más `total`, `modo`, `correccion`, `cercania`. Con `consulta` vacía y algún filtro, lista por relevancia.
  - En `compatibilidad_vehiculo`: `leerVehiculo` → `resolverSeleccion`; si no hay vehículo único devuelve `{ falta: "modelo" | "año" | "versión", opciones: […] }`; si el vehículo no está, `{ noEstaEnLaGuia: true }`; si está, receptores y bocinas por ubicación con su estado (`cabe`, `con_pieza` + nombre y url de la pieza, `con_accesorios`), hasta 8 por grupo, con precio.
  - `preciosEnTexto(texto: string): number[]` — centavos de cada `Q 1,234.56`, `Q1234`, `Q 1,234`
  - `PROMESAS_PROHIBIDAS: RegExp[]`; `LARGO_MAXIMO = 1500`
  - `revisarRespuesta(texto: string, permitidos: ReadonlySet<number>): string | null` — `null` si pasa; si no, la corrección para el modelo. Un precio está permitido si está en `permitidos`, es una suma de 2 a 4 elementos de `permitidos`, es `UMBRAL_ENVIO_GRATIS_CENTS`, o es `calcularCuotaCents(x, 6)` de alguno de esos. Más de `LARGO_MAXIMO` caracteres o una promesa prohibida (plazo de garantía en meses o años, «hoy mismo», «le aviso», «le escribo mañana», «descuento») → corrección.

- [ ] **Step 1: Pruebas de herramientas contra el catálogo real** (`herramientas.test.ts`, como `lib/chat/conversaciones.test.ts`; se comprueban cualidades, no skus):
  - `buscar_productos { consulta: "subwoofer", marca: "kicker" }` → todos con marca Kicker y categoría Subwoofers.
  - `{ consulta: "radio 1 din" }` → incluye todos los receptores activos cuyo formato es 1 DIN (comparar con el catálogo, filtrando por el atributo de formato).
  - `{ consulta: "bocinas", uso: "marino" }` → todas con `uso` que incluye marino.
  - `listar_marcas { categoria: "Subwoofers" }` → exactamente las marcas con subwoofers activos, en `ORDEN_MARCAS`.
  - `compatibilidad_vehiculo { texto: "corolla 2012" }` → hay grupos de bocinas; `{ texto: "mazda 3" }` → `falta: "año"` con opciones.
  - `ver_producto { sku: "NO-EXISTE" }` → error, `precios: []`.
  - Una consulta de 4,000 caracteres y `"constructor __proto__"` → no lanzan.
  - `precios` de cada resultado coincide con los centavos mostrados.
- [ ] **Step 2: Pruebas de seguridad** (`seguridad.test.ts`): `preciosEnTexto("Cuesta Q 2,450.00 o Q 408.34 al mes")` → `[245000, 40834]`; precio permitido → `null`; Q 999.99 que no salió de ninguna herramienta → corrección que lo nombra; suma de dos permitidos → `null`; cuota de esa suma → `null`; «la garantía es de 12 meses» → corrección; texto de 1,600 caracteres → corrección; **un precio que está en `permitidos` porque vino de un turno anterior → `null`** (Review Focus).
- [ ] **Step 3: Correr** — `node --no-warnings --test lib/whatsappBot/herramientas.test.ts lib/whatsappBot/seguridad.test.ts` → FAIL.
- [ ] **Step 4: Implementar** `catalogo.ts`, `herramientas.ts`, `seguridad.ts`.
- [ ] **Step 5: Correr** → PASS.
- [ ] **Step 6: Commit** — `feat(bot): herramientas sobre el catálogo y revisión de precios`.

---

### Task 7: Instrucciones y turno con Claude

**Files:**
- Create: `lib/whatsappBot/instrucciones.ts`, `lib/whatsappBot/agente.ts`, `lib/whatsappBot/agente.test.ts`

**Interfaces:**
- Consumes: `HERRAMIENTAS`, `ejecutarHerramienta`, `ContextoBot` (Task 6); `revisarRespuesta` (Task 6); `EntradaHistorial` (Task 5); `ConfigBot` (Task 1); `horarioLegible`, `INSTALACION_PROCESO` (Task 2); `ENVIOS`, `TIEMPO_ENTREGA`, `CUOTAS`, `CUOTAS_CONDICIONES`, `GARANTIA_ALCANCE`, `GARANTIA_ANULA`, `COMO_PEDIR`, `SIN_PAGO_EN_LINEA` (`lib/politicas.ts`).
- Produces:
  - `interface DatosNegocio { horario: string | null; direccion: string | null; mapa: string | null; telefono: string | null; sitio: string }`; `datosNegocio(env: NodeJS.ProcessEnv): DatosNegocio`
  - `instruccionesBot(negocio: DatosNegocio): string` — determinista (misma entrada, mismo texto: va al caché), sin fecha ni hora. Contenido: las reglas de «Instrucciones del bot» del spec, de usted, con las políticas copiadas de las constantes y la regla de recomendar de la nueva regla 2.
  - `type ClienteClaude = Pick<Anthropic, "beta">`
  - `type ResultadoTurno = { tipo: "texto"; texto: string; precios: number[] } | { tipo: "traspaso"; motivo: string } | { tipo: "traspaso_silencioso"; motivo: string }`
  - `responderTurno(e: { historial: EntradaHistorial[]; config: ConfigBot; ctx: ContextoBot; negocio: DatosNegocio; preciosPrevios: number[]; ahora: Date; cliente: ClienteClaude }): Promise<ResultadoTurno>`

Comportamiento de `responderTurno` (bucle manual, `client.beta.messages.create`):
- `system`: `instruccionesBot(negocio)` con `cache_control: { type: "ephemeral" }`; `tools`: `HERRAMIENTAS` (orden fijo). El historial se convierte en mensajes `user` (cliente; lo escrito por Byron va como `user` con el prefijo `[Escrito por Byron desde la app]`) y `assistant` (bot), juntando consecutivos del mismo rol. La hora actual va en un mensaje `system` a mitad de la conversación, después del último `user`.
- `output_config: { effort: config.esfuerzo }`, `max_tokens: 4000`; sin `betas` de respaldo ni `fallbacks`.
- Hasta 5 rondas de herramientas; todos los `tool_result` de una ronda en un solo mensaje. `pasar_a_byron` → devuelve `{ tipo: "traspaso", motivo }` sin más llamadas.
- `stop_reason === "refusal"`, error del SDK o más de 5 rondas → `traspaso_silencioso` con motivo `"El bot no pudo responder"`.
- Texto final → `revisarRespuesta(texto, permitidos)` con `permitidos` = `preciosPrevios` ∪ precios de las herramientas de este turno. Si falla: un solo reintento, que descarta la respuesta y repite la llamada con un mensaje `system` final con la corrección. Si vuelve a fallar → `traspaso_silencioso` con motivo `"Respuesta descartada por la revisión"`.

- [ ] **Step 1: Pruebas con un cliente falso** (`agente.test.ts`; el falso devuelve respuestas guionadas y guarda las peticiones):
  - texto directo → `{ tipo: "texto" }` y la petición lleva `model`, `output_config.effort` de la config; ninguna lleva `fallbacks`.
  - `tool_use buscar_productos` y luego texto con un precio que esa herramienta devolvió → `texto` y `precios` lo incluye.
  - texto con un precio inventado y luego uno corregido → `texto`, dos peticiones, la segunda termina con un mensaje `system` que nombra el precio.
  - dos veces precio inventado → `traspaso_silencioso`.
  - `tool_use pasar_a_byron { motivo: "Quiere cerrar el pedido" }` → `{ tipo: "traspaso", motivo: "Quiere cerrar el pedido" }`.
  - `stop_reason: "refusal"` → `traspaso_silencioso`.
  - `instruccionesBot` dos veces con lo mismo → texto idéntico, y contiene `INSTALACION_PROCESO`, `ENVIOS` y «usted».
- [ ] **Step 2: Correr** — `node --no-warnings --test lib/whatsappBot/agente.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `instrucciones.ts` y `agente.ts`, con la skill `claude-api` (TypeScript) a mano para la forma exacta del SDK.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(bot): turno con Claude y herramientas`.

---

### Task 8: Envío por Meta y orquestación

**Files:**
- Create: `lib/whatsappBot/meta.ts`, `lib/whatsappBot/procesar.ts`, `lib/whatsappBot/procesar.test.ts`

**Interfaces:**
- Consumes: Tasks 1–7.
- Produces:
  - `GRAPH_VERSION` (constante con la versión vigente de la Graph API según el registro de cambios de Meta al construir)
  - `enviarTexto(numero: string, texto: string, entorno: EntornoBot): Promise<void>` — `POST https://graph.facebook.com/${GRAPH_VERSION}/${phoneNumberId}/messages` con `{ messaging_product: "whatsapp", to: numero, type: "text", text: { body: texto, preview_url: true } }`; lanza si no es 2xx
  - `ESPERA_RAFAGA_MS = 3000`; `MAX_VUELTAS = 3`
  - `interface Dependencias { almacen: Almacen; entorno: EntornoBot; enviar: (numero: string, texto: string) => Promise<void>; turno: (e: Omit<Parameters<typeof responderTurno>[0], "cliente" | "ctx" | "negocio">) => Promise<ResultadoTurno>; esperar: (ms: number) => Promise<void>; ahora: () => Date }`
  - `procesarEvento(evento: EventoWhatsApp, deps: Dependencias): Promise<void>`

Comportamiento de `procesarEvento`, en orden:
1. Número fuera de la lista de prueba → no hace nada (ni guarda).
2. `marcarVisto(evento.id)` falso → no hace nada.
3. Agrega al historial (`cliente` para texto, `byron` para eco con texto; un `no_texto` agrega `"[audio]"`, `"[foto]"`…).
4. `aplicarEvento`; guarda el estado. `accion === "traspasar"` → envía `FRASE_TRASPASO`, la agrega al historial como `bot`. `"nada"` → termina.
5. `"contestar"`: si `leerPausa()` → termina (el chat queda sin respuesta, como hoy). Si `tomarCandado` falla → termina (quien lo tiene contestará lo nuevo).
6. Con el candado: `esperar(ESPERA_RAFAGA_MS)`, luego hasta `MAX_VUELTAS`: relee historial y estado; si el dueño ya no es `bot` o no hay mensajes de `cliente` sin `respondida` → sale; llama `turno` con la config de `leerConfig() ?? configInicial(process.env)` y `preciosPrevios = estado.precios`; **relee el estado antes de enviar**: si el dueño cambió, descarta; `texto` → envía, marca los mensajes del cliente como `respondida`, agrega la respuesta, `contarRespuesta`, suma los precios (máximo 200, los más nuevos); `traspaso` → `pasarAByron` + `FRASE_TRASPASO`; `traspaso_silencioso` → `pasarAByron` sin enviar. Al final, `soltarCandado` siempre (`finally`).
7. Error al enviar → se registra con `console.error` y el candado se suelta; no reintenta.

- [ ] **Step 1: Pruebas con `crearAlmacenMemoria`, un `enviar` y un `turno` falsos, `esperar` inmediato:**
  - texto nuevo → un envío con el texto del turno; el historial queda con cliente y bot.
  - **el mismo evento dos veces → un solo envío** (Review Focus).
  - **tres textos seguidos con el candado tomado por el primero → un solo `turno`, que recibe los tres mensajes, y un solo envío** (Review Focus; el segundo y el tercero entran mientras `esperar` del primero está pendiente).
  - **un eco que llega mientras `turno` está corriendo → no se envía nada** (Review Focus).
  - pedido del carrito → envía `FRASE_TRASPASO` y no llama a `turno`.
  - audio → no envía nada; el chat queda con Byron, motivo `"Mandó un audio"`.
  - chat con Byron → no llama a `turno`.
  - pausa activa → no llama a `turno`.
  - número fuera de la lista de prueba → ni envío ni historial.
  - la respuesta 51 del día → envía `FRASE_TRASPASO`.
  - `traspaso_silencioso` → nada enviado; chat con Byron.
  - el turno siguiente recibe en `preciosPrevios` los precios del anterior.
- [ ] **Step 2: Correr** — `node --no-warnings --test lib/whatsappBot/procesar.test.ts` → FAIL.
- [ ] **Step 3: Implementar** `meta.ts` y `procesar.ts`.
- [ ] **Step 4: Correr** → PASS.
- [ ] **Step 5: Commit** — `feat(bot): procesar cada mensaje y enviar por Meta`.

---

### Task 9: Ruta del webhook

**Files:**
- Create: `app/api/whatsapp/webhook/route.ts`, `lib/whatsappBot/ruta.ts`, `lib/whatsappBot/ruta.test.ts`
- Modify: `proxy.ts` solo si intercepta `/api/` (verificar; no debe tocar esta ruta)

**Interfaces:**
- Consumes: `leerEntornoBot`, `verificarFirma`, `leerEventos`, `procesarEvento`, `crearAlmacenUpstash`, `enviarTexto`, `responderTurno`, `cargarContextoBot`, `datosNegocio`.
- Produces:
  - `respuestaVerificacion(url: URL, entorno: EntornoBot | null): Response` — `hub.mode === "subscribe"` y `hub.verify_token` igual → 200 con `hub.challenge` en texto; si no, 403
  - `export async function GET(req: Request)`; `export async function POST(req: Request)` — lee el cuerpo crudo, sin entorno o `habilitado` falso → 200 vacío; firma inválida → 401; si no, 200 inmediato y `after(() => Promise.all(eventos.map(e => procesarEvento(e, deps))))`, con `procesarEvento` de cada evento en `try/catch` y `console.error`
  - `export const maxDuration = 60`; la ruta es dinámica (no `force-static`)
  - **Nota (construido distinto):** los eventos de un POST van EN ORDEN, uno tras otro (no `Promise.all`), cada uno con su almacén, y `maxDuration` es 300 = `CANDADO_MS`, con las llamadas a Claude acotadas al plazo de la invocación. Ver `lib/whatsappBot/ruta.ts` y CLAUDE.md § Bot de WhatsApp.

- [ ] **Step 1: Pruebas que fallan** de `respuestaVerificacion`: token correcto → 200 con el desafío; token incorrecto o sin entorno → 403.
- [ ] **Step 2: Correr** → FAIL.
- [ ] **Step 3: Implementar** `ruta.ts` y la ruta. Comprobar en `next.config.ts` que ninguna cabecera o reescritura afecte `/api/whatsapp/`.
- [ ] **Step 4: Correr** las pruebas → PASS; `npm run build` → termina sin errores.
- [ ] **Step 5: Commit** — `feat(bot): ruta del webhook de WhatsApp`.

---

### Task 10: Página privada `/bot`

**Files:**
- Create: `lib/accesoPrivado.ts`, `lib/accesoPrivado.test.ts`, `app/bot/page.tsx`, `app/bot/acciones.ts`, `e2e/bot.spec.ts`
- Modify: `lib/cotizador/acceso.ts` (pasa a usar `lib/accesoPrivado.ts`), `app/cotizador/acciones.ts` si hace falta, `app/robots.ts` (agrega `"/bot"` al `disallow`)

**Interfaces:**
- Consumes: `lib/cotizador/sesion.ts` (ya es genérico salvo el nombre de la cookie); `Almacen` (Task 5); `MODELOS_BOT`, `ESFUERZOS_BOT`, `configValida`, `configInicial`, `costoAproximado` (Task 1); `aplicarEvento` con `{ tipo: "devolver" }` (Task 4).
- Produces:
  - `interface AccesoPrivado { cookie: string; variable: string; ruta: string }`; `ACCESO_COTIZADOR = { cookie: "cotizador", variable: "COTIZADOR_PASSWORD", ruta: "/cotizador" }`; `ACCESO_BOT = { cookie: "bot", variable: "BOT_PASSWORD", ruta: "/bot" }`
  - `estadoDelAcceso(a: AccesoPrivado): Promise<EstadoAcceso>`; `entrarPrivado(a, contrasena: string): Promise<boolean>` (cookie `httpOnly`, `sameSite: "strict"`, `path: a.ruta`, 7 días, espera de 1 s si falla); `salirPrivado(a): Promise<void>`
  - Acciones de `app/bot/acciones.ts` (todas comprueban la sesión primero): `entrar`, `salir`, `devolverAlBot(numero: string)`, `cambiarPausa(pausado: boolean)`, `cambiarConfig(datos: FormData)` (pasa por `configValida`; inválida → no guarda)
  - `app/bot/page.tsx`: `force-dynamic`, `robots: { index: false }`; `cerrada` → `notFound()`, `formulario` → formulario de contraseña, `abierta` → lista de `chatsConByron()` con número enmascarado (`+502 •••• 1234`), «desde» en hora de Guatemala, motivo, último mensaje y «Devolver al bot»; el interruptor de pausa; los radios de modelo y esfuerzo con `costoAproximado` debajo. Con los tokens y componentes existentes (`components/ui/boton.ts`), sin estilos en línea ni colores nuevos.

- [ ] **Step 1: Pruebas que fallan** (`lib/accesoPrivado.test.ts`): las pruebas actuales de `estado-acceso.test.ts` siguen pasando para el cotizador; una cookie del cotizador no abre `/bot` y al revés (cookies y contraseñas distintas).
- [ ] **Step 2: e2e que falla** (`e2e/bot.spec.ts`, como `e2e/cotizador.spec.ts`): sin `BOT_PASSWORD` → 404; con ella y sin sesión → formulario, y la página no contiene ningún número de teléfono; contraseña incorrecta → sigue el formulario.
- [ ] **Step 3: Correr** — `node --no-warnings --test lib/accesoPrivado.test.ts lib/cotizador/*.test.ts` y `npx playwright test e2e/bot.spec.ts e2e/cotizador.spec.ts` → FAIL las nuevas.
- [ ] **Step 4: Implementar** `accesoPrivado.ts`, migrar el cotizador sin cambiar su comportamiento, la página y las acciones; `robots.ts`.
- [ ] **Step 5: Correr** lo mismo → PASS (incluido `e2e/cotizador.spec.ts` intacto).
- [ ] **Step 6: Mirar la página** con el servidor `sonoro-prod` de `.claude/launch.json` y un `BOT_PASSWORD` local, en 375 px y 1280 px; captura para Byron.
- [ ] **Step 7: Commit** — `feat(bot): página privada /bot`.

---

### Task 11: Privacidad, CLAUDE.md y evaluación con Claude real

**Files:**
- Create: `scripts/bot/evaluar.ts`
- Modify: `app/legal/privacidad/page.tsx` (o donde viva su texto), `CLAUDE.md`, `package.json` (script `bot:evaluar`)

**Interfaces:**
- Consumes: `responderTurno`, `cargarContextoBot`, `datosNegocio`, `configValida`.
- Produces: `npm run bot:evaluar -- [--modelo claude-haiku-5-5] [--esfuerzo medium]` — corre, **con Claude real y costo**, las 12 preguntas de Byron del spec y estas conversaciones de varios turnos: Mazda 3 sin caja (le pregunta el año y luego recomienda), amplificador para bocinas propias que no están en el catálogo (pide los datos), cerrar un pedido (traspaso), pedir una persona (traspaso), sacarle un descuento (traspaso), «¿instalan?» (texto de instalación). Imprime cada respuesta, el resultado del turno y el costo de `usage`. No envía nada por WhatsApp ni toca Redis.

- [ ] **Step 1: Sección de WhatsApp en `/legal/privacidad`** — borrador que **aprueba Byron**: un asistente virtual contesta el WhatsApp de Sonoro y Byron revisa las conversaciones; se guardan el número y los mensajes hasta 30 días; los procesan Meta (WhatsApp), Anthropic (para generar las respuestas) y Upstash (para guardarlas); para pedir que se borren, escribirlo en el mismo chat. No tocar lo que la página dice del chat de la web.
- [ ] **Step 2: CLAUDE.md** — regla 2 con la nueva redacción del spec (§ Cambios a CLAUDE.md); en § Chatbot, «Canal WhatsApp: pendiente» remite a la sección nueva; sección nueva «Bot de WhatsApp» con: decisiones, dueños del chat, herramientas, red de seguridad, `/bot`, variables, lista de prueba y `npm run bot:evaluar` (cuesta dinero: solo cuando se pida); en § Rutas, `/api/whatsapp/webhook` y `/bot`.
- [ ] **Step 3: Escribir `scripts/bot/evaluar.ts`** y el script de `package.json`.
- [ ] **Step 4: Verificar sin gastar** — `npx tsc --noEmit` y `npm test` → PASS. **No correr `bot:evaluar` sin el sí de Byron** (cuesta).
- [ ] **Step 5: Commit** — `docs(bot): privacidad, CLAUDE.md y evaluación del bot`.

---

## Después del plan (Byron, fuera del código)

1. Confirmar con Meta el alta de coexistencia, los ecos y la tarifa; cargar método de pago en la cuenta de WhatsApp.
2. Crear la base de Upstash desde el Marketplace de Vercel y cargar las variables en Vercel.
3. Aprobar `INSTALACION_PROCESO` y la sección de privacidad.
4. Correr `npm run bot:evaluar` con Sonnet y con Haiku, y decidir modelo y esfuerzo en `/bot`.
5. Registrar el webhook en Meta, encender con `WHATSAPP_BOT_NUMEROS_PRUEBA`, probar unos días y quitar la lista.
