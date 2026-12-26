# Bot sin reglas de texto — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** que el código del bot compruebe solo lo exacto y que el sentido de una respuesta lo revise Haiku.

**Architecture:** `compatibilidad_vehiculo` recibe campos y compara nombres normalizados. `seguridad.ts` revisa solo montos con moneda y largo. `revision.ts` hace una llamada a Haiku con salida estructurada, después de la regla de montos y dentro del mismo reintento de `agente.ts`.

**Tech Stack:** TypeScript, `@anthropic-ai/sdk` (`output_config.format` con `json_schema`), Node test runner.

**Spec:** `docs/superpowers/specs/2026-12-26-bot-sin-reglas-de-texto-design.md`

## Global Constraints

- Modelo de la revisión: siempre `claude-haiku-5-5`. Plazo: 8 segundos, sin reintentos. Si falla, la respuesta se envía.
- `WHATSAPP_BOT_REVISION=false` la apaga; cualquier otro valor la deja encendida.
- `lib/chat/` y `lib/busqueda/` no cambian.
- Ninguna expresión ni lista de palabras nueva para interpretar español en `lib/whatsappBot/`.
- No se llama a Claude real sin permiso de Byron (`bot:medir`, `bot:evaluar`).
- El log nunca lleva texto del cliente ni de la respuesta.

## Review Focus

- El cliente dice su presupuesto en letras («dos mil») y el bot lo repite con «Q»: la regla lo rechaza y la corrección le pide no escribir ese monto. Task 2.
- Haiku cita palabras que no están en la respuesta: el problema se ignora. Task 3.
- Un modelo con espacios o guiones distintos («Mazda3», «CR V», «F150») coincide. Task 1.
- Un chat guardado antes de este cambio, sin `descartada`, se sigue leyendo. Task 4.
- Queda poco tiempo de la función: la revisión no puede alargarla. Task 3.

### Task 1: Vehículos por campos

**Files:** `lib/whatsappBot/herramientas.ts`, `instrucciones.ts`, sus pruebas, `pruebas/conducta/`.

**Produces:** `compatibilidad_vehiculo({ marca: string, modelo: string, anio: number | null, version: string | null })`.

- [ ] Pruebas: nombres normalizados; modelo que no coincide → `falta: "modelo"`, `opciones` y `aviso`; marca fuera de la guía → `noEstaEnLaGuia` y `marcasEnLaGuia`; año nulo o fuera; versión nula → `falta: "versión"`; versión fuera de la lista o `"ninguna"` → `noEstaEnLaGuia`.
- [ ] Implementar y borrar de `NUMEROS_EN_LETRAS` a `modeloPorCodigo`.
- [ ] Quitar `VERSIONES` del banco de conducta. Commit.

### Task 2: Regla exacta de montos

**Files:** `lib/whatsappBot/seguridad.ts` y su prueba.

**Produces:** `preciosEnTexto(texto): number[]`, `montosDeLaPersona(texto): number[]` (toda cifra escrita, en centavos), `revisarRespuesta(texto, permitidos): string | null`.

- [ ] Pruebas: formatos con moneda, negrita y espacios; `$` siempre rechazado; cifras sin moneda ignoradas; sumas, cuota y umbral como hoy; largo.
- [ ] Implementar, borrar promesas, plazos, descuentos, porcentajes, letras y años. Quitar `RESPUESTAS_DEL_BOT` del banco. Commit.

### Task 3: Revisión de sentido

**Files:** crear `lib/whatsappBot/revision.ts` y su prueba; modificar `agente.ts`, `textos` de políticas compartidas, `.env.example`, `app/api/whatsapp/webhook/route.ts` si hace falta.

**Produces:** `revisarSentido({ texto, mensajeCliente, cliente }): Promise<string | null>` (la corrección, o null) y `revisionActiva(env): boolean`.

- [ ] Pruebas: petición (modelo, esquema, plazo), problema → corrección, cita ausente ignorada, tipo con otra mayúscula aceptado, error o JSON roto → null; en el agente: reintento, segundo rechazo → silencio, `mensaje` de traspaso rechazado → frase fija, apagada no llama.
- [ ] Implementar. Commit.

### Task 4: Respuestas descartadas en el panel

**Files:** `dueno.ts`, `almacen.ts`, `procesar.ts`, `vistaPanel.ts`, `components/bot/ListaChats.ts`, `app/legal/privacidad/page.tsx`, pruebas.

**Produces:** `EstadoChat.descartada?: { texto: string; porque: string }`.

- [ ] Pruebas: se guarda con el traspaso, sobrevive a la lectura, se borra al devolver, sale enmascarada en la fila.
- [ ] Implementar. Commit.

### Task 5: Medición y documentación

**Files:** `pruebas/bot/reales.json`, `pruebas/bot/apartadas.json`, `scripts/bot/medir.ts`, `scripts/bot/evaluacion.ts` (320i, C200, Corolla Cross, Hilux, versión que no está), `package.json`, `CLAUDE.md`.

- [ ] `npm run bot:medir`: imprime rechazadas y dejadas pasar contra los mínimos del spec, y el costo.
- [ ] Suite completa, tipos, lint, build y e2e. Commit.
