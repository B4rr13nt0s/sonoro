# Bot de WhatsApp por Zernio — diseño

21 de diciembre de 2026. Reemplaza la conexión directa con la WhatsApp Cloud API de Meta por Zernio. El resto del bot (`docs/superpowers/specs/2026-12-17-bot-whatsapp-design.md`) no cambia.

## Por qué

El bot está publicado y contesta en el número de prueba de Meta, pero el 5295-5555 real no está conectado. Para conectarlo directo con Meta en coexistencia, Sonoro tendría que registrarse como proveedor de tecnología. Ese registro es irrevocable, y desde diciembre varios negocios verificados reportan en el foro de Meta que después no pueden conectar su número (error 1007, sin respuesta de Meta). Byron decidió esperar.

Zernio ya es proveedor ante Meta. Conecta un número que sigue en la app WhatsApp Business (coexistencia) escaneando un QR, sin que Sonoro tenga app propia de Meta ni registro de proveedor. Byron eligió **reemplazar** la conexión de Meta por la de Zernio, y no mantener las dos, porque es la vía que hoy funciona (21 de diciembre de 2026).

## Metas

- El bot contesta en el 5295-5555 y Byron sigue usando la app WhatsApp Business en el mismo número.
- Lo que Byron escribe desde la app le pasa el chat, como hoy.
- Todo lo que el bot ya hace sigue igual: dueño del chat, candados, red de seguridad, tope diario, 30 días, `/admin/bot`, lista de prueba, clientes sin número visible.

## Lo que no se hace

- Mantener la conexión directa con Meta al lado. Se borra (sigue en el historial de Git).
- Usar la bandeja de entrada, los flujos, las automatizaciones o las plantillas de Zernio. Zernio es solo el cable.
- Descargar fotos o audios del cliente. El bot no los ve, y Byron los ve en su app.
- Usar el SDK `@zernio/node`. Basta con `fetch` y una firma HMAC; el cliente ya es así con Meta.
- Iniciar conversaciones o mandar plantillas. El bot sigue sin hablar primero.

## Lo que sería un fracaso aunque funcione

- Que Zernio, o la IA de Meta, conteste por su cuenta en el número.
- Que una respuesta del propio bot le pase el chat a Byron.
- Que el texto de los clientes quede guardado en Zernio sin que `/legal/privacidad` lo diga.

## Enfoques

| | Qué es | A favor | En contra |
|---|---|---|---|
| A. Las dos conexiones, una variable elige | Lector y envío de Zernio al lado de los de Meta | Volver a Meta es cambiar una variable | Dos lectores que mantener. Igual no pueden andar a la vez en la misma cuenta de WhatsApp |
| **B. Reemplazar Meta por Zernio** (elegido) | El lector, la firma y el envío pasan a ser los de Zernio | Menos código; es lo que hoy funciona | Volver a Meta directo es rehacer el adaptador (el código de hoy queda en Git) |
| C. AgentKit o el SDK de Zernio | Generar otro agente, o usar `@zernio/node` | — | AgentKit no trae lo que el bot ya hace; el SDK suma una dependencia para un `fetch` |

## Cómo funciona Zernio (lo que el diseño usa)

> **Corrección (21 de diciembre de 2026):** los campos de `message.received` y `message.sent` de abajo y de § Lectura de eventos son del formato v1. El webhook es v2 y manda otro (`type`, `data.object`, `data.conversation`; esquemas en `zernio.com/openapi-v2.json`), sin `source`. Vale lo que dicen `lib/whatsappBot/webhook.ts` y CLAUDE.md.

Leído en docs.zernio.com el 21 de diciembre de 2026. Las fuentes van al final.

- **API:** `Authorization: Bearer sk_…`; base v2 `https://api.zernio.com/v2`. **v1 deja de tener soporte el 7 de marzo de 2027**, así que todo se hace en v2.
- **Webhook:** Zernio manda sus propios eventos (no el formato de Meta) y pide un 2xx en menos de 5 s. Reintenta hasta 7 veces en unas 51 h, y una misma entrega puede llegar dos veces. Firma v2 con el estándar *Standard Webhooks*: cabeceras `webhook-id`, `webhook-timestamp` (segundos unix) y `webhook-signature` (`v1,` + base64 del HMAC-SHA256 de `{id}.{timestamp}.{cuerpo}`), con un secreto `whsec_…` que devuelve `POST /v2/webhooks`. En v1 la firma era `X-Zernio-Signature`: hexadecimal en minúsculas del HMAC del cuerpo, sin marca de tiempo.
- **`message.received`:** `message.text`; `message.attachments[]` con `type` image, video, file, sticker, audio o share; `message.platformMessageId` (el wamid de Meta); `message.conversationId` (id de Zernio); `message.sentAt` (ISO 8601); `message.sender.id` (el teléfono sin «+», o el BSUID si no hay teléfono); `message.sender.phoneNumber` (E.164, puede faltar); `message.sender.businessScopedUserId` (BSUID); `account.accountId`; `metadata` (respuestas a botones y listas; `standby`). Arriba, `id` es el id del evento.
- **`message.sent`:** el mismo esquema, con `direction: "outgoing"`. `source` vale `whatsapp_business_app` (escrito en la app del teléfono), `cloud_api` (enviado por Zernio: API, panel o difusión) o `meta_business_agent`. `sentVia` vale `api`, `human` (panel de Zernio), `broadcast`… y `null` si no lo envió Zernio. El cliente es `conversation.participantId`. Los ecos de la app pueden traer `metadata.unsupported` (código 131051, por ejemplo un álbum).
- **Envío:** `POST /v2/messages` con `Idempotency-Key` (obligatorio) y `{ "conversationId", "message" }`, o `{ "accountId", "to", "message" }` para un teléfono con ventana abierta. `linkPreview` viene encendido por defecto. Responde `messageId` (wamid). Si falla, el cuerpo es `{ error: { code, type, message, requestId, retryable } }`.
- **Ritmo:** con 2 cuentas o menos, 60 llamadas por minuto al equipo; el límite de WhatsApp es de unos 10 mensajes por minuto a un mismo cliente.
- **Privacidad:** por defecto Zernio guarda el texto de los mensajes. Con *zero content retention* (`PATCH /v2/content-retention`, `{ "mode": "none" }`, por equipo) guarda solo identificadores, y un evento que falla sus reintentos se pierde.
- **Costo:** 2 cuentas gratis, 10,000 envíos al mes gratis por equipo y los recibidos gratis. Un número propio en coexistencia no paga cuota de número. **Conectar exige un método de pago** (si no hay, responde 402). Meta cobra aparte, a la cuenta de WhatsApp de Sonoro (1,000 respuestas de servicio al mes gratis).
- **Coexistencia:** se conecta con `onboarding=business_app` (el defecto), escaneando el QR desde la app. Necesita WhatsApp Business 2.24.17 o más nueva, sin el PIN de dos pasos y sin otro proveedor conectado. Hay que abrir la app al menos cada 14 días. El historial se sincroniza hasta 6 meses atrás si se activa compartirlo. Sin grupos ni llamadas por API. Si la cuenta de WhatsApp (WABA) ya tenía un webhook de otra app, deja de recibir eventos en el acto.

## El diseño

### Lo que cambia y lo que no

Cambian solo las piezas que hablan con Meta: la lectura y la firma del webhook (`lib/whatsappBot/webhook.ts`), el envío (`lib/whatsappBot/meta.ts`, que pasa a ser `zernio.ts`), las credenciales (`config.ts`), la ruta (`ruta.ts`, `app/api/whatsapp/webhook/route.ts`), y lo que dicen `.env.example`, CLAUDE.md y `/legal/privacidad`.

No cambian `procesar.ts` (salvo cómo llega el destino al envío, abajo), `dueno.ts`, `agente.ts`, `herramientas.ts`, `seguridad.ts`, `instrucciones.ts`, `textos.ts`, el almacén de Redis, `/admin/bot` ni `bot:evaluar`. El tipo `EventoWhatsApp` sigue siendo la frontera: todo lo de Zernio se traduce a él.

La URL no cambia: `https://sonoro.gt/api/whatsapp/webhook`, sin www.

### Firma

Se verifica la firma v2 (*Standard Webhooks*) sobre los bytes crudos, como hoy: la ruta lee el cuerpo una sola vez. Se rechaza con 401 si falta una cabecera, si la firma no coincide (en tiempo constante; `webhook-signature` puede traer varias firmas separadas por espacio, y basta con que coincida una) o si `webhook-timestamp` se aleja más de 5 minutos de la hora actual. El secreto `whsec_…` se decodifica de base64 (lo que va después de `whsec_`) antes de usarlo como llave del HMAC, como dice el estándar.

**Al constructor le toca confirmar** que los eventos de `POST /v2/webhooks` traen el mismo cuerpo que la documentación de `message.received` y `message.sent`. Esas páginas los describen sin decir si son v1 o v2. Si v2 cambia el cuerpo, se lee el de v2. Si v2 no sirve para estos eventos, se usa v1 con `X-Zernio-Signature`, y queda anotado en CLAUDE.md que hay que migrar antes del 7 de marzo de 2027.

El GET con el desafío `hub.challenge` de Meta desaparece. Sin un GET, Next responde 405, y está bien.

### Lectura de eventos

Cada POST trae **un** evento (Zernio no los junta como Meta). `leerEventos` devuelve una lista de cero o un elemento, para no tocar `procesarEnOrden`.

- Se descarta todo lo que no sea `message.received` o `message.sent`, o cuya `message.platform` no sea `whatsapp`, o cuyo `account.accountId` no sea `ZERNIO_ACCOUNT_ID`. Esto último es por si algún día hay otra cuenta en el mismo equipo de Zernio.
- Se descarta lo que traiga `metadata.standby: true` (la conversación la controla otra app). Los grupos no se filtran: en coexistencia no existen, y reconocerlos por la falta de BSUID descartaría a los clientes que llegan con teléfono y sin BSUID (decisión del diseño, tras la revisión).
- **El id del mensaje** (lo que se marca visto en `wa:visto` y lo que «Devolver al bot» compara) es `message.platformMessageId`, el wamid de Meta, como hoy. Si no viene, se usa el `id` del evento. Un reintento de Zernio trae el mismo wamid, así que se descarta como hoy.
- **`ts`** sale de `message.sentAt`. Si no se puede leer, se usa la hora actual, como hoy.
- **El cliente:** `numero` es `sender.phoneNumber` reducido a dígitos o, si no hay teléfono, el BSUID (`sender.businessScopedUserId`, que tiene que cumplir `esBsuid`). Si llegaron los dos, `bsuid` va aparte, para que `claveDelChat` siga encontrando un chat que empezó sin número. En `message.sent`, el cliente es `conversation.participantId`, más el BSUID si la conversación lo trae (al constructor le toca ver qué campos trae `conversation` en el webhook). Se normaliza igual que en `message.received`: si cumple `esBsuid` es un BSUID, si no se reduce a dígitos. **Si `participantId` es un id interno de Zernio**, el eco caería en otra clave y Byron no tomaría el chat. Eso se comprueba en el paso 8 de Byron, con un eco real. Si pasa, se agrega `wa:conv:<conversationId>` → clave del chat, escrita junto con `wa:chat` y con el mismo vencimiento (`pxat`), y el eco busca el chat por ahí.
- **`message.received`:**
  - Con `message.text` no vacío y sin adjuntos → `texto`.
  - Con adjuntos → `no_texto`, con la clase del primer adjunto: image → imagen, video → video, file → documento, sticker → sticker, audio → audio, el resto → otro.
  - Sin texto ni adjuntos (una ubicación, un contacto, una reacción, la respuesta a un botón que el bot nunca manda) → `no_texto`, clase `otro`. Hoy una reacción se descarta: si Zernio la manda como evento aparte (`reaction.received`), ya queda fuera por el primer filtro.
  - Una foto con pie de foto es `no_texto` (imagen), como hoy: el bot no ve el pie.
- **`message.sent`:**
  - `sentVia === "api"` → **se descarta**: es una respuesta del bot. Esto reemplaza en la práctica a la huella de `wa:enviando`, pero la huella se queda como segunda línea. No cuesta nada y cubre el caso de que un envío del bot llegara con `sentVia` distinto.
  - `source === "whatsapp_business_app"`, o `sentVia === "human"` (Byron escribiendo desde el panel de Zernio) → `eco`, con `message.text` o `null`. Un eco sin texto (una foto, o `metadata.unsupported`) cambia el dueño, como hoy.
  - `meta_business_agent`, `broadcast`, `sequence`, `workflow` y los demás se descartan, y queda una línea en el log (sin texto ni número). Si alguno aparece, algo está contestando en el número que no es el bot.

### Envío

`enviarTexto` pasa a `POST https://api.zernio.com/v2/messages`, con `Authorization: Bearer ${ZERNIO_API_KEY}`, un `Idempotency-Key` nuevo (UUID) por llamada, 10 s de tiempo límite y cuerpo `{ "conversationId": …, "message": texto }`. La vista previa de enlaces queda encendida (el defecto), como hoy (`preview_url: true`). Devuelve el `messageId` para `marcarVisto`, como hoy. Según la documentación de v2 es el wamid (`messageIds` trae todos), el mismo id que traen después los eventos. Si responde algo que no es 2xx, lanza un error con el estado, `error.code` y `error.type`, sin el texto, el número ni la clave.

**El destino.** Con un BSUID solo se puede enviar por `conversationId`. Por eso el envío usa siempre el `conversationId`:

- `EventoWhatsApp` suma `conversacion?: string` (el `message.conversationId`).
- `EstadoChat` (`dueno.ts`, se guarda en `wa:chat:<número>`) suma `conversacion?: string`. `procesarEvento` lo copia del evento cada vez que llega uno, en la misma escritura que ya hace, para no agregar otra.
- `Dependencias.enviar` pasa a recibir `(numero, conversacion, texto)`. `procesar.ts` toma `conversacion` del evento, o del resumen del chat si el evento no la trae.
- **Sin `conversacion`** (un chat guardado antes del cambio), el envío usa `{ "accountId", "to": numero, "message" }` si `numero` es un teléfono. Si es un BSUID, no se envía y queda una línea en el log. Ese caso solo puede venir de chats viejos del número de prueba.

Como cualquier escritura del resumen, `conversacion` vence con el chat (30 días). No agrega una clave nueva en Redis.

### Credenciales

| Sale | Entra |
|---|---|
| `WHATSAPP_ACCESS_TOKEN` | `ZERNIO_API_KEY` (`sk_…`, la clave de la API) |
| `WHATSAPP_PHONE_NUMBER_ID` | `ZERNIO_ACCOUNT_ID` (la cuenta de WhatsApp conectada, `account.accountId`) |
| `WHATSAPP_APP_SECRET` | `ZERNIO_WEBHOOK_SECRET` (`whsec_…`) |
| `WHATSAPP_VERIFY_TOKEN` | — |

`WHATSAPP_BOT_ENABLED`, `WHATSAPP_BOT_MODEL`, `WHATSAPP_BOT_EFFORT`, `WHATSAPP_BOT_NUMEROS_PRUEBA`, `ANTHROPIC_API_KEY`, `ADMIN_PASSWORD` y las de Upstash no cambian. Sin cualquiera de las tres de Zernio, el webhook responde 200 sin tocar la red, como hoy sin las de Meta. Las cuatro de Meta se borran de Vercel después de comprobar que el número real funciona.

### Privacidad

- *Zero content retention* se activa en el equipo de Zernio **antes** de conectar el número. Así Zernio no guarda el texto de ningún mensaje. **Los webhooks siguen trayendo el texto**: la documentación dice que en ese modo «los webhooks son tu única copia». Lo que se pierde es el texto en la API de Zernio (las respuestas traen `contentNotRetained: true`) y los eventos que agotan sus reintentos. El bot no lee nada de la API, así que no le afecta.
- En `/legal/privacidad`, sección «Si nos escribes por WhatsApp», la frase de los servicios pasa a ser la siguiente. **Byron tiene que aprobar este texto:**

  > «En esa conversación intervienen cuatro servicios: Meta, que opera WhatsApp; Zernio, que conecta nuestro número de WhatsApp con el asistente y no guarda el contenido de los mensajes; Anthropic, que procesa los mensajes para que el asistente redacte las respuestas; y Upstash, donde se guarda la conversación.»

  El resto de la página no cambia.

### Lo que hace Byron (no es código)

Va en este orden, y CLAUDE.md lo guarda como guía:

1. Crear la cuenta de Zernio y agregar una tarjeta.
2. Activar *zero content retention* en el equipo.
3. Crear la clave de la API.
4. En la app WhatsApp Business del 5295-5555: actualizarla a 2.24.17 o más nueva, quitar el PIN de dos pasos, desvincular la IA de la app (Business AI) si está activa y activar compartir el historial.
5. Conectar el número desde Zernio con «Connect existing WhatsApp Business app» y escanear el QR. **Dejar que el flujo cree una cuenta de WhatsApp (WABA) nueva**, y no elegir la de la app de Meta con el número de prueba. Anotar el `accountId`.
6. Registrar el webhook con `POST /v2/webhooks`: URL `https://sonoro.gt/api/whatsapp/webhook`, eventos `message.received` y `message.sent`, filtrado a esa cuenta. Guardar el secreto `whsec_…`.
7. En Vercel: las tres variables de Zernio, y `WHATSAPP_BOT_NUMEROS_PRUEBA` con un número personal de Byron que no sea el 5295-5555. Recién entonces se publica el código (merge a `main`).
8. Probar desde ese número. Comprobar que el bot contesta, que **una respuesta del bot no le pasa el chat a Byron**, y que **un mensaje escrito desde la app sí se lo pasa** (se ve en `/admin/bot`). Cuando funcione, borrar las cuatro variables de Meta. Unos días después, vaciar la lista de prueba.

**Orden de publicación** (decisión del diseño, tras la revisión): el código se construye y se prueba antes, pero se publica en el paso 7. Desde ese momento el bot deja de contestar en el número de prueba de Meta, porque ya no lee sus firmas. Solo lo usa Byron, así que no se busca evitarlo. Entre los pasos 6 y 7, los eventos de Zernio reciben 401 y se reintentan, y con la lista de prueba no se contesta a ningún cliente.

Sigue valiendo: **nunca registrar el 5295-5555 en «Configuración de producción» de Meta.** El registro como proveedor de tecnología ya no hace falta.

### Pruebas

- `webhook.test.ts` se reescribe con eventos de Zernio: firma v2 buena, mala, vieja (más de 5 minutos), con varias firmas y sin cabeceras; texto; cada clase de adjunto; sin texto ni adjuntos; con teléfono y BSUID, solo BSUID y sin ninguno; `standby`; otra cuenta u otra plataforma; ecos de la app con y sin texto; `sentVia` `api` (descartado) y `human` (eco); `meta_business_agent` (descartado); JSON ilegible.
- `zernio.test.ts` reemplaza a `meta.test.ts`: URL, cabeceras (`Idempotency-Key` distinta en cada llamada), cuerpo con `conversationId` y con `accountId` + `to`, el BSUID sin conversación, el error sin datos del cliente y el tiempo límite.
- `ruta.test.ts`, `config.test.ts` y `procesar.test.ts` se ajustan a la firma nueva y a que `conversacion` llegue al envío y quede en el resumen.
- Ninguna prueba toca la red.

### CLAUDE.md

§ Bot de WhatsApp se actualiza: la conexión es por Zernio, cambian las variables, el eco es `message.sent` con `source` y `sentVia`, cambian la URL de envío y los pasos de Byron, y la lista «Por verificar al salir a producción» se reemplaza (la forma real de los eventos v2 de Zernio, que no haya ecos dobles, la coexistencia real, el *zero content retention* activo). El párrafo de la ruta deja de hablar del GET y de la Graph API `v27.0`.

## Lo que queda al constructor

- Cómo partir los archivos (si `webhook.ts` se queda con ese nombre, si hay un `zernio.ts` para envío y firma).
- La forma exacta de leer `conversation` en `message.sent` y del cuerpo v2, una vez confirmada contra la documentación.
- Los mensajes de log, sin texto ni números completos, como hoy.

## Fuentes

docs.zernio.com, leído el 21 de diciembre de 2026: `/platforms/whatsapp`, `/platforms/whatsapp/connect`, `/platforms/whatsapp/inbox`, `/platforms/whatsapp/pricing`, `/webhooks`, `/webhooks/inbox/message-received`, `/webhooks/inbox/message-sent`, `/webhooks/create-webhook-settings`, `/v2/conversations/send-message`, `/v2/conversations/list-conversations`, `/quickstart`, `/guides/rate-limits`, `/security/zero-content-retention`, `/multi-tenant/own-apps`, `/pricing/inbox`, `/pricing/social`; zernio.com/blog/whatsapp-coexistence.
