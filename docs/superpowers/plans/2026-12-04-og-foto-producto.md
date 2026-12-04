# Foto del producto en la vista previa — plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La imagen OG de una ficha muestra la foto del producto junto a sus datos.

**Architecture:** `lib/og/foto.ts` baja la primera foto (WebP en Blob), la convierte con `sharp` a un data URI que satori entiende, y convierte a JPG la imagen final. `app/producto/[slug]/opengraph-image.tsx` dibuja la tarjeta de dos paneles.

**Tech Stack:** Next 16 (`next/og`), sharp ^0.35.5, node:test, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-04-og-foto-producto-design.md`

## Global Constraints

- Imagen de 1200 × 630, `image/jpeg`, menos de 300,000 bytes.
- Izquierda 630 × 630 blanca con la primera foto entera (sin recortar); derecha 570 × 630 en `#0b0b0c`: marca, nombre, precio (`formatQ`), logo.
- Sin foto: la tarjeta de hoy. Inactivo o retirado: sin precio.
- Se pregenera como hoy: `revalidate = 604800`, `dynamicParams = false`, `generateStaticParams` sin cambios.
- Sin degradados, sin sombras, sin copy nuevo.
- La foto se lee de la URL del catálogo, no de `assets/productos/`.

## Review Focus

- Blob no responde, tarda o devuelve 404 → tarjeta sin foto y aviso; el build no se cae (Task 1).
- La URL devuelve algo que no es una imagen → igual: `null` (Task 1).
- Foto no cuadrada (una escena apaisada) → entera, con franjas blancas, sin recorte (Task 1).
- Foto o PNG con transparencia → fondo blanco, no negro, al pasar a JPG (Task 1).
- Nombre o precio largos en el panel de 570 px → nada se corta ni se sale (Task 2, revisión visual de los casos extremos).

---

### Task 1: Conversión de imágenes

**Files:**
- Create: `lib/og/foto.ts`
- Test: `lib/og/foto.test.ts`
- Modify: `package.json`, `package-lock.json` (`sharp` pasa de devDependencies a dependencies: ahora corre en la función que revalida)

**Interfaces (Produces):**
- `fotoParaOg(url: string, pedir?: typeof fetch): Promise<string | null>` — data URI `data:image/jpeg;base64,…`, a lo sumo 550 × 550 (`fit: "inside"`, sin agrandar), aplanado sobre blanco. Con error de red, estado no 2xx o bytes que no son imagen: `console.warn` con la URL y `null`. `AbortSignal.timeout(10_000)`.
- `aJpeg(imagen: ArrayBuffer): Promise<Uint8Array<ArrayBuffer>>` — JPG calidad 85, aplanado sobre blanco.

- [ ] **Step 1: Tests que fallan** (imágenes creadas con `sharp({ create })`, `pedir` falso):
  - «convierte un WebP en data URI JPG»: el URI empieza con `data:image/jpeg;base64,`.
  - «una foto apaisada entra entera»: 1600 × 800 → 550 × 275.
  - «una foto chica no se agranda»: 200 × 200 → 200 × 200.
  - «la transparencia queda blanca»: RGBA transparente → píxel (0,0) ≥ 250 en los tres canales.
  - «un 404, un error de red y bytes que no son imagen dan null».
  - «aJpeg entrega JPG»: empieza con `FF D8`, mide 1200 × 630 y pesa menos de 300_000.
- [ ] **Step 2:** `node --no-warnings --test lib/og/foto.test.ts` → falla (módulo inexistente).
- [ ] **Step 3:** `npm install --save-prod sharp@^0.35.5` e implementar `lib/og/foto.ts`.
- [ ] **Step 4:** mismo comando → pasa.

### Task 2: La tarjeta

**Files:**
- Modify: `app/producto/[slug]/opengraph-image.tsx`
- Create: `e2e/og-producto.spec.ts`
- Modify: `CLAUDE.md` (§ Imágenes: la OG de la ficha lleva la foto, es JPG, y el porqué)

**Interfaces (Consumes):** `fotoParaOg`, `aJpeg` de Task 1.

- [ ] **Step 1: e2e que falla.** El slug sale de `data/catalog.json`: el primer producto activo con foto y el primero activo sin foto. Se pide la URL del `meta[property="og:image"]` de cada ficha (solo la ruta, contra el servidor de pruebas). Se asierta, en los dos: `content-type` `image/jpeg`, cuerpo < 300_000 bytes, 1200 × 630. Con foto: el píxel (10, 10) es blanco (≥ 250) y el (1190, 10) negro (≤ 20). Sin foto: ambos ≤ 20.
- [ ] **Step 2:** `npx playwright test e2e/og-producto.spec.ts --project=chromium` → falla (`image/png`).
- [ ] **Step 3:** En la ruta: `contentType = "image/jpeg"`; `const foto = producto?.imagenes[0] ? await fotoParaOg(producto.imagenes[0].url) : null`. Con `foto`, dos paneles: izquierdo 630 px blanco con la imagen centrada (`objectFit: "contain"`, 550 × 550); derecho 570 px, padding 56, marca arriba, nombre (44 px) al medio, precio (48 px) y logo (200 px de ancho) abajo, apilados. Sin `foto`, el árbol actual intacto. Devolver `new Response(await aJpeg(await new ImageResponse(…).arrayBuffer()), { headers: { "content-type": "image/jpeg" } })`. Actualizar el comentario de cabecera (ya hay fotos).
- [ ] **Step 4:** e2e → pasa. `npm test`, `npm run typecheck`, `npm run lint` → sin fallas.
- [ ] **Step 5: Revisión visual.** Con el build de producción (`sonoro-prod`, puerto 3100), bajar al scratchpad las tarjetas de: el nombre más largo con foto, el precio más alto con foto, un componente, una escena apaisada si la hay y un producto sin foto. Mirarlas. Confirmar en el log del build que no hubo avisos de fotos, y que la tarjeta más pesada queda bajo 300,000 bytes.

**Commit y PR:** solo cuando Byron lo pida (regla de la sesión); no commitear dentro de las tareas.
