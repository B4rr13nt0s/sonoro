# Bot de WhatsApp por Zernio — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Que el bot reciba y envíe por Zernio (API v2) en vez de la WhatsApp Cloud API de Meta, sin cambiar nada de lo que el bot decide.

**Architecture:** `EventoWhatsApp` sigue siendo la frontera. Se reescriben las piezas que hablan con el proveedor: `config.ts` (credenciales), `webhook.ts` (firma *Standard Webhooks* y lectura de `message.received`/`message.sent`), `meta.ts` → `zernio.ts` (envío por `POST /v2/messages`) y `ruta.ts`/`route.ts` (sin GET; la firma usa tres cabeceras y la hora). El id de conversación de Zernio viaja en el evento, se guarda en `EstadoChat` y el envío lo usa.

**Tech Stack:** TypeScript, Next.js (ruta en `app/`), `node:test` (`npm test`), `node:crypto`, `fetch`. Sin dependencias nuevas.

**Spec:** `docs/superpowers/specs/2026-12-21-bot-zernio-design.md`. Léelo antes de cada tarea: este plan no repite sus razones.

## Global Constraints

- Todo en la API **v2** de Zernio: base `https://api.zernio.com/v2`. La v1 deja de tener soporte el 7 de marzo de 2027.
- Sin SDK: `fetch` y `node:crypto`. Ninguna dependencia nueva en `package.json`.
- Variables nuevas: `ZERNIO_API_KEY`, `ZERNIO_ACCOUNT_ID`, `ZERNIO_WEBHOOK_SECRET`. Se borran `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET` y `WHATSAPP_VERIFY_TOKEN`. Las demás `WHATSAPP_BOT_*` no cambian.
- El webhook nunca lanza ni devuelve 5xx: 200, o 401 con la firma inválida.
- Ningún log lleva texto del cliente, número completo (se usa `numeroOculto`) ni credenciales.
- La URL del webhook no cambia: `https://sonoro.gt/api/whatsapp/webhook`, sin www.
- Tolerancia de `webhook-timestamp`: 5 minutos (300 s) en los dos sentidos.
- Tiempo límite del envío: 10 s (`TIEMPO_LIMITE_MS`, como hoy).
- Pruebas: `npm test` (todo `**/*.test.ts` con `node --test`). Ninguna prueba toca la red. Al terminar cada tarea también corren `npm run typecheck` y `npm run lint`.
- Mensajes de commit en español, con el estilo del repo (`fix(bot): …`, `feat(bot): …`), y la línea `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Byron escribe desde la app y el chat no pasa a él**, porque `conversation.participantId` del eco no da la misma clave que el mensaje del cliente (el formato es «+502…», o el cliente llegó con BSUID). Se espera que el eco caiga en el mismo chat. Prueba en la Task 2: el eco con `participantId` «+50255551234» da `numero` «50255551234».
2. **Una respuesta del bot vuelve como eco y le pasa el chat a Byron.** Se espera que `sentVia: "api"` se descarte aunque `source` sea `cloud_api`. Prueba en la Task 2.
3. **Un cliente sin número visible recibe la respuesta.** Se espera que el envío use `conversationId`, y que un BSUID sin conversación no envíe nada ni lance. Pruebas en las Tasks 3 y 4.
4. **Una firma con la hora vieja, o un reenvío con el mismo cuerpo,** entra como válida. Se espera un 401 fuera de los 300 s. Prueba en la Task 2.
5. **Un evento de otra cuenta del equipo de Zernio, o de otra plataforma** (Instagram, si algún día se conecta), entra al bot. Se espera que se descarte. Prueba en la Task 2.

---

### Task 1: Credenciales de Zernio

**Files:**
- Modify: `lib/whatsappBot/config.ts`, `lib/whatsappBot/config.test.ts`, `.env.example`, `playwright.config.ts`
- Modify (solo los objetos `EntornoBot` de prueba): `lib/whatsappBot/procesar.test.ts`, `lib/whatsappBot/ruta.test.ts`, `lib/whatsappBot/meta.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export interface EntornoBot {
    habilitado: boolean;
    apiKey: string;        // ZERNIO_API_KEY
    accountId: string;     // ZERNIO_ACCOUNT_ID
    webhookSecret: string; // ZERNIO_WEBHOOK_SECRET
    numerosPrueba: string[] | null;
  }
  export function leerEntornoBot(env: EntornoCrudo): EntornoBot | null; // null si falta cualquiera de las tres
  ```

- [ ] **Step 1: Escribir las pruebas que fallan** en `config.test.ts`. Reemplaza las de `leerEntornoBot`:
  - `leerEntornoBot: con las tres de Zernio → apiKey, accountId y webhookSecret`. Con `ZERNIO_API_KEY: "sk_x"`, `ZERNIO_ACCOUNT_ID: "acc1"`, `ZERNIO_WEBHOOK_SECRET: "whsec_x"` y `WHATSAPP_BOT_ENABLED: "true"` da `deepEqual` `{ habilitado: true, apiKey: "sk_x", accountId: "acc1", webhookSecret: "whsec_x", numerosPrueba: null }`.
  - `leerEntornoBot: falta o está vacía cualquiera de las tres → null`, una aserción por variable.
  - `leerEntornoBot: las variables de Meta ya no bastan → null`, con solo las cuatro `WHATSAPP_*` viejas.
  - Las pruebas de `numerosPrueba` y `habilitado` se quedan, con las variables nuevas.
- [ ] **Step 2: Correr** `node --no-warnings --test lib/whatsappBot/config.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** `EntornoBot` y `leerEntornoBot` con las firmas de arriba. Hay que actualizar el comentario del doc («null si falta cualquiera de las tres credenciales»).
- [ ] **Step 4: Ajustar los objetos de prueba** `EntornoBot` de `procesar.test.ts`, `ruta.test.ts` y `meta.test.ts` a la forma nueva (`apiKey`, `accountId`, `webhookSecret`). Lo demás de esas pruebas no se toca en esta tarea. `meta.test.ts` sigue probando el código de Meta hasta la Task 3: su objeto solo tiene que compilar, y `meta.ts` lee `entorno.apiKey` como token y `entorno.accountId` como id del número, solo para compilar, hasta que la Task 3 lo borra. Igual con `ruta.ts`: `entorno.webhookSecret` en lugar de `appSecret`, y `respuestaVerificacion` compara contra `entorno.webhookSecret` hasta la Task 5.
- [ ] **Step 5: `.env.example`.** Reemplaza el bloque de las cuatro de Meta por las tres de Zernio, cada una con su comentario: `ZERNIO_API_KEY` (clave `sk_…` de zernio.com/dashboard/api-keys; se muestra una sola vez), `ZERNIO_ACCOUNT_ID` (el `accountId` de la cuenta de WhatsApp conectada) y `ZERNIO_WEBHOOK_SECRET` (el `whsec_…` que devuelve `POST /v2/webhooks`). Va con la nota de la URL sin www, que hoy está en `WHATSAPP_VERIFY_TOKEN`. En `playwright.config.ts`, `SIN_SERVICIOS_DEL_BOT` cambia las cuatro claves viejas por las tres nuevas, vacías.
- [ ] **Step 6: Correr** `npm test`, `npm run typecheck` y `npm run lint`. Esperado: PASS.
- [ ] **Step 7: Commit** `feat(bot): credenciales de Zernio en vez de las de Meta`.

### Task 2: Firma y lectura de eventos de Zernio

**Files:**
- Modify: `lib/whatsappBot/webhook.ts`
- Test: `lib/whatsappBot/webhook.test.ts` (se reescribe entero)

**Interfaces:**
- Consumes: `esBsuid`, `soloDigitos` (`config.ts`).
- Produces:
  ```ts
  interface Cliente { numero: string; bsuid?: string; conversacion?: string }
  export type EventoWhatsApp = Cliente & ( /* las tres variantes de hoy, sin cambios */ );
  export interface CabecerasFirma { id: string | null; timestamp: string | null; firma: string | null }
  export const TOLERANCIA_FIRMA_S = 300;
  export function verificarFirma(cuerpo: string | Uint8Array, cabeceras: CabecerasFirma, secreto: string, ahoraMs: number): boolean;
  export function leerEventos(payload: unknown, accountId: string): EventoWhatsApp[]; // 0 o 1 elemento
  ```
  `ClaseNoTexto` no cambia.

- [ ] **Step 1: Escribir las pruebas de la firma.** Usa un helper `firmar(id, ts, cuerpo, secreto)` que calcule `"v1," + base64(HMAC-SHA256(llave, `${id}.${ts}.${cuerpo}`))`, donde la llave son los bytes base64 decodificados de lo que va después de `whsec_`.
  - `firma válida → true`, con `ahoraMs = ts * 1000`.
  - `vector del estándar → true`: secreto `whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw`, id `msg_p5jXN8AQM9LWM0D4loKWxJek`, timestamp `1614265330`, cuerpo `{"test": 2432232314}` y firma `v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=`. **Antes de confiar en este vector, compáralo con las pruebas de github.com/standard-webhooks/standard-webhooks.** Si no coincide, usa el de ahí, no cambies el algoritmo para que pase.
  - `varias firmas separadas por espacio: basta una → true` (`"v1,malo v1,<buena>"`).
  - `false` en cada caso: cuerpo alterado, secreto distinto, id distinto, falta cualquiera de las tres cabeceras, firma sin `v1,`, `ahoraMs` 301 s después o antes del timestamp, timestamp que no es número, secreto vacío o sin `whsec_`.
- [ ] **Step 2: Escribir las pruebas de `leerEventos`.** Usa un helper `recibido(mensaje, extra?)` que arme `{ id: "evt_1", event: "message.received", timestamp, message: { platform: "whatsapp", conversationId: "conv1", platformMessageId: "wamid.A", sentAt: "2026-12-21T15:00:00Z", text: "hola", attachments: [], sender: { id: "50255551234", phoneNumber: "+50255551234" }, ...mensaje }, account: { accountId: "acc1" }, ...extra }`, y uno `enviado(...)` análogo con `event: "message.sent"`, `direction: "outgoing"` y `conversation: { participantId: "50255551234" }`.
  - `texto → { tipo: "texto", id: "wamid.A", numero: "50255551234", conversacion: "conv1", texto: "hola", ts: Date.parse("2026-12-21T15:00:00Z") }`.
  - `sin platformMessageId → id del evento ("evt_1")`.
  - `sentAt ilegible → ts = Date.now() aproximado` (como la prueba de hoy).
  - `con teléfono y BSUID → numero = dígitos, bsuid aparte`, con `businessScopedUserId: "US.13491208655302741918"`.
  - `solo BSUID → numero = BSUID, sin bsuid`, sin `phoneNumber` y con `sender.id` igual al BSUID.
  - `sin teléfono ni BSUID válido → []`.
  - `adjuntos → no_texto` con la clase del primero: image → imagen, video → video, file → documento, sticker → sticker, audio → audio, share → otro. Una imagen con `text` («pie») sigue siendo `no_texto` imagen.
  - `sin texto ni adjuntos → no_texto clase otro`.
  - `metadata.standby: true → []`.
  - `account.accountId distinto → []`; `message.platform: "instagram" → []`; `event: "message.read" → []`; payload que no es objeto, o `message` que falta → `[]` sin lanzar.
  - `eco de la app → { tipo: "eco", id: "wamid.B", numero: "50255551234", conversacion: "conv1", texto: "ya le escribo", ts }`, con `source: "whatsapp_business_app"` y `sentVia: null`.
  - `eco con participantId "+50255551234" → numero "50255551234"` (Review Focus 1).
  - `eco con participantId BSUID → numero = BSUID`.
  - `eco sin texto, o con metadata.unsupported → texto null`.
  - `sentVia "api" → []`, también con `source: "cloud_api"` (Review Focus 2).
  - `sentVia "human" con source "cloud_api" → eco` (Byron desde el panel de Zernio).
  - `source "meta_business_agent", o sentVia "broadcast"/"workflow" → []`.
- [ ] **Step 3: Correr** `node --no-warnings --test lib/whatsappBot/webhook.test.ts`. Esperado: FAIL.
- [ ] **Step 4: Implementar `verificarFirma`** con la firma de arriba. Compara cada firma `v1,` en tiempo constante (`timingSafeEqual` sobre bytes de igual largo), y rechaza si `|ahoraMs/1000 − timestamp| > TOLERANCIA_FIRMA_S`. Nunca lanza.
- [ ] **Step 5: Implementar `leerEventos`** con la firma de arriba, siguiendo el spec § Lectura de eventos. Para `message.sent` que no es eco ni de `api`, escribe una línea `console.warn("[bot] envío ajeno al bot en el número: source=… sentVia=…")` (sin texto ni número). Borra el código de Meta (`entry`, `changes`, `smb_message_echoes`, `X-Hub-Signature-256`). El comentario de la cabecera del módulo pasa a hablar de Zernio.
- [ ] **Step 6: Adaptar `ruta.ts` y `route.ts` lo mínimo para compilar.** `manejarPost` recibe `CabecerasFirma` (como en la Task 5) y llama a `verificarFirma(..., Date.now())` y a `leerEventos(payload, entorno.accountId)`; `route.ts` arma las tres cabeceras. Sus pruebas se reescriben en la Task 5: mientras tanto, se marcan con `test.skip` las que dependen de la firma de Meta, con el comentario `// Task 5`.
- [ ] **Step 7: Correr** `npm test`, `npm run typecheck` y `npm run lint`. Esperado: PASS.
- [ ] **Step 8: Commit** `feat(bot): leer y verificar los webhooks de Zernio`.

### Task 3: Envío por Zernio

**Files:**
- Create: `lib/whatsappBot/zernio.ts`, `lib/whatsappBot/zernio.test.ts`
- Delete: `lib/whatsappBot/meta.ts`, `lib/whatsappBot/meta.test.ts`
- Modify: los imports de `numeroOculto` en `procesar.ts` y `ruta.ts`, y el de `enviarTexto` en `app/api/whatsapp/webhook/route.ts`

**Interfaces:**
- Consumes: `EntornoBot` (Task 1), `esBsuid`.
- Produces:
  ```ts
  export const API_ZERNIO = "https://api.zernio.com/v2";
  export function numeroOculto(numero: string): string; // sin cambios, movida desde meta.ts
  /** Envía por conversationId; sin él, por accountId + to si numero es teléfono. Con un BSUID sin conversación lanza un Error con name "sin_conversacion", sin llamar a fetch. Lanza si Zernio no responde 2xx. Devuelve messageId, o null si la respuesta no lo trae. */
  export function enviarTexto(destino: { numero: string; conversacion?: string }, texto: string, entorno: EntornoBot): Promise<string | null>;
  ```

- [ ] **Step 1: Escribir las pruebas que fallan** en `zernio.test.ts`, con el mismo `conFetch` de `meta.test.ts`:
  - `con conversación: POST a ${API_ZERNIO}/messages, Bearer apiKey, Content-Type JSON, cuerpo { conversationId, message } y devuelve messageId`. La respuesta es `{ conversationId: "conv1", messageId: "wamid.X", messageIds: ["wamid.X"] }`.
  - `Idempotency-Key presente y distinta en dos llamadas`.
  - `sin conversación y con teléfono: cuerpo { accountId, to, message }`.
  - `BSUID sin conversación: lanza name "sin_conversacion" y no llama a fetch` (Review Focus 3).
  - `respuesta sin messageId → null`.
  - `4xx/5xx → lanza con estado, error.code y error.type, sin el texto, el número ni la clave`. Comprueba que el mensaje no contiene ni el texto enviado, ni `"50255551234"`, ni la `apiKey`.
  - `usa una señal de tiempo límite` (`init.signal` definido).
  - `numeroOculto("50255551234") === "…1234"`.
- [ ] **Step 2: Correr** `node --no-warnings --test lib/whatsappBot/zernio.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar `zernio.ts`** con la firma de arriba. Usa `crypto.randomUUID()` para la clave, `AbortSignal.timeout(10_000)` y nada de `linkPreview` (el defecto ya es `true`). Borra `meta.ts` y `meta.test.ts`, y cambia los imports.
- [ ] **Step 4: Correr** `npm test`, `npm run typecheck` y `npm run lint`. Esperado: PASS. Hasta la Task 4, `route.ts` llama `enviar: (numero, texto) => enviarTexto({ numero }, texto, entorno)`.
- [ ] **Step 5: Commit** `feat(bot): enviar por la API v2 de Zernio`.

### Task 4: La conversación viaja hasta el envío

**Files:**
- Modify: `lib/whatsappBot/dueno.ts` (tipo), `lib/whatsappBot/almacen.ts` (`estadoChatValido`), `lib/whatsappBot/procesar.ts`, `app/api/whatsapp/webhook/route.ts`
- Test: `lib/whatsappBot/almacen.test.ts`, `lib/whatsappBot/procesar.test.ts`

**Interfaces:**
- Consumes: `EventoWhatsApp.conversacion` (Task 2) y `enviarTexto(destino, …)` (Task 3).
- Produces:
  - `EstadoChat` suma `conversacion?: string`.
  - `Dependencias.enviar: (destino: { numero: string; conversacion?: string }, texto: string) => Promise<string | null>`.

- [ ] **Step 1: Escribir las pruebas que fallan.**
  - `almacen.test.ts`: `estadoChatValido conserva conversacion si es texto no vacío y la omite si no` (con un número, `""` o ausente, el resultado no trae la propiedad).
  - `procesar.test.ts`:
    - `un mensaje con conversacion la guarda en el resumen del chat`: después de `procesarEvento`, `leerChat(numero).conversacion === "conv1"`.
    - `la respuesta del bot se envía con la conversación del evento`: `deps.enviar` recibe `{ numero, conversacion: "conv1" }`.
    - `la frase de espera usa la conversación guardada aunque el evento no la traiga`: el chat se guardó con `conv1` y llega un evento sin `conversacion` que provoca un traspaso.
    - `una conversación nueva reemplaza a la guardada`.
    - `el eco también guarda la conversación`.
    - Las pruebas existentes que inspeccionan `enviar` pasan a la forma `(destino, texto)`.
- [ ] **Step 2: Correr** `node --no-warnings --test lib/whatsappBot/almacen.test.ts lib/whatsappBot/procesar.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar.**
  - `estadoChatValido` copia `conversacion` solo si es `string` no vacío.
  - En `procesarEvento`, dentro del `conEscritura` que ya existe, antes de `guardarChat`: `if (evento.conversacion) r.estado.conversacion = evento.conversacion`. No agregues otra escritura.
  - `enviarYRecordar` arma el destino con `{ numero, conversacion: (await deps.almacen.leerChat(numero))?.conversacion }`. Para entonces el `guardarChat` del evento ya corrió, así que cubre la respuesta, la frase de espera y el aviso.
  - En `route.ts`: `enviar: (destino, texto) => enviarTexto(destino, texto, entorno)`.
  - El error `sin_conversacion` de `enviarTexto` ya cae en el `catch` de `enviarYRecordar`, que lo registra como envío fallido (sin número completo). No hace falta código aparte. Agrega a `procesar.test.ts` la prueba `un BSUID sin conversación guardada no rompe el procesamiento`, con un `enviar` que lanza ese error.
- [ ] **Step 4: Correr** `npm test`, `npm run typecheck` y `npm run lint`. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(bot): responder por la conversación de Zernio`.

### Task 5: La ruta sin Meta

**Files:**
- Modify: `lib/whatsappBot/ruta.ts`, `app/api/whatsapp/webhook/route.ts`
- Test: `lib/whatsappBot/ruta.test.ts`

**Interfaces:**
- Consumes: `verificarFirma`, `CabecerasFirma`, `leerEventos(payload, accountId)` (Task 2).
- Produces:
  ```ts
  export function manejarPost(cuerpo: Uint8Array, cabeceras: CabecerasFirma, d: DependenciasRuta): Promise<Response>;
  ```
  `respuestaVerificacion` desaparece, y con ella el `GET` de `route.ts`. `DependenciasRuta.reloj` (ya existe) da la hora para la firma.

- [ ] **Step 1: Ajustar las pruebas** de `ruta.test.ts`. Borra el bloque «GET: verificación de Meta» y la prueba de la línea ~342 que usa `respuestaVerificacion`. El helper `firmar` pasa a producir las tres cabeceras de *Standard Webhooks* con `ENTORNO.webhookSecret = "whsec_" + base64("secreto-de-prueba")`, y los payloads de prueba pasan a ser eventos de Zernio con `account.accountId === ENTORNO.accountId`. Pruebas nuevas:
  - `firma vieja (reloj 301 s después) → 401 y nada programado`.
  - `firma de otro secreto → 401`.
  - `evento de otra cuenta → 200 y nada programado`.
  - `la hora de la firma sale de d.reloj`.
- [ ] **Step 2: Correr** `node --no-warnings --test lib/whatsappBot/ruta.test.ts`. Esperado: FAIL.
- [ ] **Step 3: Implementar** `manejarPost` con la firma de arriba: `verificarFirma(cuerpo, cabeceras, entorno.webhookSecret, (d.reloj ?? Date.now)())` y `leerEventos(payload, entorno.accountId)`. Lo demás no cambia (procesar en orden, plazos, logs). En `route.ts`, el `POST` arma `CabecerasFirma` con `req.headers.get("webhook-id")`, `("webhook-timestamp")` y `("webhook-signature")`. Borra `GET` y el import de `respuestaVerificacion`. El comentario de la cabecera de `ruta.ts` y de `route.ts` pasa a decir Zernio.
- [ ] **Step 4: Correr** `npm test`, `npm run typecheck` y `npm run lint`. Esperado: PASS. Busca con `grep -rn "graph.facebook\|X-Hub-Signature\|hub.challenge\|smb_message_echoes\|WHATSAPP_ACCESS_TOKEN\|WHATSAPP_APP_SECRET\|WHATSAPP_VERIFY_TOKEN\|WHATSAPP_PHONE_NUMBER_ID" --include=*.ts --include=*.tsx lib app components scripts e2e playwright.config.ts`. Esperado: sin resultados.
- [ ] **Step 5: Commit** `feat(bot): el webhook recibe de Zernio`.

### Task 6: Privacidad y CLAUDE.md

**Files:**
- Modify: `app/legal/privacidad/page.tsx` (o el archivo de esa carpeta que tiene la frase de los servicios, línea ~37), `CLAUDE.md`
- Test: si hay una prueba o e2e que fija el texto de la privacidad (búscala con `grep -rn "tres servicios" e2e lib app`), ajústala.

- [ ] **Step 1: Cambiar la frase** de «Si nos escribes por WhatsApp». Reemplaza «En esa conversación intervienen tres servicios: Meta, que opera WhatsApp; Anthropic, que procesa los mensajes para que el asistente redacte las respuestas; y Upstash, donde se guarda la conversación.» por el texto aprobado, letra por letra:

  > En esa conversación intervienen cuatro servicios: Meta, que opera WhatsApp; Zernio, que conecta nuestro número de WhatsApp con el asistente y no guarda el contenido de los mensajes; Anthropic, que procesa los mensajes para que el asistente redacte las respuestas; y Upstash, donde se guarda la conversación.

- [ ] **Step 2: CLAUDE.md, § Bot de WhatsApp.**
  - En el primer párrafo, la conexión es por Zernio, con un enlace a este spec y a este plan.
  - En «La ruta»: no hay GET; la firma es *Standard Webhooks* (`webhook-id`, `webhook-timestamp`, `webhook-signature`, 300 s de tolerancia) con `ZERNIO_WEBHOOK_SECRET`; un evento por POST, filtrado a `ZERNIO_ACCOUNT_ID`; el envío es `POST https://api.zernio.com/v2/messages` por `conversationId` (`lib/whatsappBot/zernio.ts`); y la URL se registra en Zernio, no en Meta.
  - En «Concurrencia»: el eco es `message.sent`; `sentVia: "api"` se descarta antes de llegar a `procesar.ts`, y la huella de `wa:enviando` queda como segunda línea.
  - En «Datos»: `wa:chat` guarda también `conversacion`.
  - En «Variables»: las tres de Zernio en vez de las cuatro de Meta.
  - En «Clientes sin número visible»: se les contesta por la conversación.
  - «Por verificar al salir a producción» se reemplaza por: la forma real de los eventos v2 de Zernio (en especial `conversation.participantId` en `message.sent`, y si hace falta `wa:conv:<conversationId>`, spec § Lectura de eventos); que una respuesta del bot no le pase el chat a Byron; que un mensaje de la app sí se lo pase; *zero content retention* activo; Upstash real; Claude real; Fluid compute; la URL sin www.
  - Un apartado nuevo, «Conectar el número», con los 8 pasos de Byron del spec y la regla de **nunca registrar el 5295-5555 en «Configuración de producción» de Meta**.
  - En § Chatbot, la línea «Canal WhatsApp: no usa este motor» queda igual.
- [ ] **Step 3: Correr** `npm test`, `npm run typecheck`, `npm run lint` y `npm run format:check`. Esperado: PASS.
- [ ] **Step 4: Commit** `docs(bot): Zernio en privacidad y en CLAUDE.md`.

### Task 7: Verificación de punta a punta, sin red

**Files:**
- Test: `lib/whatsappBot/ruta.test.ts` (una prueba de integración, sin Upstash real ni Meta)

- [ ] **Step 1: Escribir la prueba** `un mensaje firmado de Zernio llega al envío con su conversación`. Usa `manejarPost` con las dependencias de memoria de `procesar.test.ts` (`almacen-memoria.ts`, un `turno` falso que responde texto y un `enviar` que anota sus llamadas) y un evento firmado. Al ejecutar lo programado, `enviar` recibe `{ numero: "50255551234", conversacion: "conv1" }` y el texto del turno. Si después se pasa por `manejarPost` el eco `message.sent` de ese envío, con `sentVia: "api"`, el chat sigue con dueño `bot`.
- [ ] **Step 2: Correr** `npm test`. Esperado: PASS. Corre también `npm run build`: `.env.local` puede no tener las variables, y sin ellas el build tiene que pasar igual.
- [ ] **Step 3: Commit** `test(bot): recorrido completo de un mensaje de Zernio`.

---

## Después del plan (no es código)

La publicación (merge a `main`) espera al paso 7 de Byron (spec § Lo que hace Byron). No se hace merge al terminar las tareas.
