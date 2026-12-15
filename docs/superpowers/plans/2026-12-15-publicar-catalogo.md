# Publicar catálogo y vehículos desde Google Sheets: plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Dos botones, uno en cada libro de Google Sheets, que publican el catálogo y los vehículos sin pasar por la computadora. El del catálogo revisa antes los precios sospechosos.

**Architecture:** Un Apps Script en cada libro agrega el menú. El del catálogo corre la revisión previa contra el `data/catalog.json` publicado y lanza por `workflow_dispatch` un proceso de GitHub Actions. Cada proceso baja su libro con la API de Drive (cuenta de servicio y JWT firmado con `node:crypto`, sin dependencias nuevas), corre los importadores sin tocarlos, el freno de slugs y las pruebas, y hace commit de `data/` en `main`. Vercel publica.

**Tech Stack:** TypeScript con `tsx` y `node --test`, GitHub Actions, Google Drive API v3, Google Apps Script (V8).

**Spec:** `docs/superpowers/specs/2026-12-15-publicar-catalogo-design.md`

## Global Constraints

- Los importadores (`scripts/import-catalog.ts`, `scripts/import-vehiculos.ts` y `scripts/catalogo/*`) **no se modifican**.
- No se agregan dependencias a `package.json`. Drive se llama con `fetch`, y el JWT se firma con `node:crypto`.
- Los procesos hacen commit **solo de `data/`**, como `github-actions[bot]`, y push a `main`. Si falla cualquier paso, no hay commit.
- Mensajes de commit: `datos: publica el catálogo desde Google Sheets` y `datos: publica los vehículos desde Google Sheets`.
- `concurrency: { group: publicar-datos, cancel-in-progress: false }` en los dos procesos. `permissions: contents: write` solo en ellos.
- Secretos: `GOOGLE_SERVICE_ACCOUNT_JSON`, `SHEET_ID_CATALOGO` y `SHEET_ID_VEHICULOS`. Ningún log imprime su contenido.
- La revisión previa es solo del catálogo. Umbrales: un cambio de precio **mayor a 50 %**, un precio **menor a Q 10.00**, `precio_antes` **≤** precio, y **más de 10** productos que pasan a agotado o inactivos.
- Precios en pantalla con el formato de `formatQ`: `Q 2,450.00`, con espacio duro y dos decimales.
- Token del libro: fine-grained, solo este repo, solo **Actions: read & write**. Se guarda en las Propiedades del script como `GITHUB_TOKEN`.
- Texto fijo tras lanzar el proceso: «Publicación iniciada. En unos minutos está en el sitio; si falla te llega un correo.»
- Repo: `B4rr13nt0s/sonoro`. El catálogo publicado se lee de `https://raw.githubusercontent.com/B4rr13nt0s/sonoro/main/data/catalog.json`.

## Review Focus

1. **Encabezados con otra grafía** («Precio », «SKU»): la revisión los encuentra igual (trim y minúsculas). Su test está en la Tarea 3.
2. **Precio escrito como texto o vacío en una fila activa:** la revisión no se cae y lo lista como hallazgo («el precio no es un número»). Test en la Tarea 3.
3. **Filas vacías al final de una hoja** (sin sku): se ignoran y no producen hallazgos. Test en la Tarea 3.
4. **Un libro de Drive que es un `.xlsx` subido y no una hoja nativa:** se descarga con `alt=media` en vez de `export`. Test en la Tarea 1.
5. **Un slug que cambia y SÍ tiene redirección** (por `retirados.json` con `reemplazo`): no frena. Test en la Tarea 2.

---

### Task 1: Bajar un libro de Google Drive

**Files:**
- Create: `scripts/publicar/google.ts`
- Create: `scripts/publicar/bajar-libro.ts`
- Test: `scripts/publicar/google.test.ts`

**Interfaces:**
- Produces:
  - `jwtCuentaServicio(cuenta: { client_email: string; private_key: string }, ahoraSeg: number): string`. Devuelve un JWT RS256 con `{ iss: client_email, scope: "https://www.googleapis.com/auth/drive.readonly", aud: "https://oauth2.googleapis.com/token", iat: ahoraSeg, exp: ahoraSeg + 3600 }`, en base64url.
  - `urlDescarga(id: string, mimeType: string): string`.
  - `MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"`.
  - CLI: `tsx scripts/publicar/bajar-libro.ts <catalogo|vehiculos>`. Lee `GOOGLE_SERVICE_ACCOUNT_JSON` y `SHEET_ID_CATALOGO` o `SHEET_ID_VEHICULOS`, y escribe `data/source/<libro>.xlsx`.

- [ ] **Step 1: Write the failing tests** (`scripts/publicar/google.test.ts`, mismo estilo que `scripts/slug.test.ts`)

```ts
test("jwtCuentaServicio: claims y firma verificable", () => {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const jwt = jwtCuentaServicio({ client_email: "x@y.iam.gserviceaccount.com", private_key: pem }, 1_000);
  const [h, c, firma] = jwt.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(h, "base64url").toString()), { alg: "RS256", typ: "JWT" });
  assert.deepEqual(JSON.parse(Buffer.from(c, "base64url").toString()), {
    iss: "x@y.iam.gserviceaccount.com",
    scope: "https://www.googleapis.com/auth/drive.readonly",
    aud: "https://oauth2.googleapis.com/token",
    iat: 1_000,
    exp: 4_600,
  });
  assert.ok(verify("RSA-SHA256", Buffer.from(`${h}.${c}`), publicKey, Buffer.from(firma, "base64url")));
});

test("urlDescarga: hoja nativa se exporta a xlsx", () => {
  assert.equal(
    urlDescarga("ABC", "application/vnd.google-apps.spreadsheet"),
    `https://www.googleapis.com/drive/v3/files/ABC/export?mimeType=${encodeURIComponent(MIME_XLSX)}`,
  );
});

test("urlDescarga: un .xlsx subido a Drive se baja tal cual", () => {
  assert.equal(urlDescarga("ABC", MIME_XLSX), "https://www.googleapis.com/drive/v3/files/ABC?alt=media");
});
```

- [ ] **Step 2: Run them and confirm they fail.** Run: `node --no-warnings --test scripts/publicar/google.test.ts`. Expected: FAIL, porque el módulo no existe.

- [ ] **Step 3: Implement `jwtCuentaServicio`, `urlDescarga` and `MIME_XLSX` in `scripts/publicar/google.ts`.** Usa `createSign("RSA-SHA256")` y `Buffer.toString("base64url")`.

- [ ] **Step 4: Run the tests and confirm they pass.** Same command. Expected: PASS (3 tests).

- [ ] **Step 5: Implement the CLI `scripts/publicar/bajar-libro.ts`.**
  1. Valida el argumento: `catalogo` o `vehiculos`. Con otro valor, sale con código 1.
  2. Si falta una variable, sale con código 1 y el mensaje «Falta el secreto X en GitHub (docs/publicar-catalogo.md)».
  3. Pide el token con `POST https://oauth2.googleapis.com/token`, `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer`, `assertion=<jwt>`.
  4. Lee `GET files/{id}?fields=mimeType,name` y descarga desde `urlDescarga`.
  5. Comprueba que el archivo empieza con `PK`, la firma de un zip. Si no, sale con «Lo que bajó de Drive no es un .xlsx».
  6. Escribe `data/source/<libro>.xlsx` e imprime `✔ <name> → data/source/<libro>.xlsx (<n> KB)`.
  7. Un 403 o 404 de Drive sale con «La cuenta de servicio no tiene acceso al libro: compártelo con su correo como lector».
  8. Ningún mensaje imprime el JSON ni el token.

- [ ] **Step 6: Typecheck.** Run: `npm run typecheck`. Expected: sin errores.

- [ ] **Step 7: Commit.**

```bash
git add scripts/publicar/google.ts scripts/publicar/google.test.ts scripts/publicar/bajar-libro.ts
git commit -m "feat(publicar): bajar un libro de Google Drive con una cuenta de servicio"
```

### Task 2: Freno de slugs

**Files:**
- Create: `scripts/publicar/slugs.ts`
- Create: `scripts/publicar/slugs-cambiados.ts`
- Test: `scripts/publicar/slugs.test.ts`

**Interfaces:**
- Produces:
  - `type ProductoSlug = { sku: string; slug: string; nombre: string }`.
  - `slugsSinRedireccion(antes: ProductoSlug[], despues: ProductoSlug[], redirigidos: ReadonlySet<string>): { sku: string; nombre: string; antes: string; despues: string }[]`. `redirigidos` es el conjunto de slugs viejos con una redirección `source: "/producto/<slug>"`.
  - CLI: `tsx scripts/publicar/slugs-cambiados.ts <ruta-catalog-antes.json>`. Compara contra `data/catalog.json`. Sale con código 1 si hay alguno.

- [ ] **Step 1: Write the failing tests**

```ts
const p = (sku: string, slug: string) => ({ sku, slug, nombre: `N ${sku}` });

test("sin cambios de slug no frena", () => {
  assert.deepEqual(slugsSinRedireccion([p("A", "a")], [p("A", "a")], new Set()), []);
});
test("slug cambiado sin redirección frena", () => {
  assert.deepEqual(slugsSinRedireccion([p("A", "a")], [p("A", "a2")], new Set()), [
    { sku: "A", nombre: "N A", antes: "a", despues: "a2" },
  ]);
});
test("slug cambiado con redirección no frena", () => {
  assert.deepEqual(slugsSinRedireccion([p("A", "a")], [p("A", "a2")], new Set(["a"])), []);
});
test("producto nuevo o que ya no viene no cuenta como cambio", () => {
  assert.deepEqual(slugsSinRedireccion([p("A", "a")], [p("B", "b")], new Set()), []);
});
```

- [ ] **Step 2: Run them and confirm they fail.** Run: `node --no-warnings --test scripts/publicar/slugs.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `slugsSinRedireccion` in `scripts/publicar/slugs.ts`.**

- [ ] **Step 4: Run the tests and confirm they pass.** Expected: PASS (4 tests).

- [ ] **Step 5: Implement the CLI `scripts/publicar/slugs-cambiados.ts`.**
  1. Lee los dos JSON.
  2. Arma `redirigidos` desde `(await import("../../next.config.ts")).default.redirects()`. Para cada `source` que calce con `^/producto/([^/:]+)$`, guarda el slug. Se corre desde la raíz, porque `next.config.ts` lee `process.cwd()`.
  3. Si hay slugs sin redirección, imprime una línea por cada uno («El slug de NOMBRE (SKU) cambió de a a b y no tiene redirección 301: agrégala en un commit aparte (CLAUDE.md § Mantenimiento) y vuelve a publicar») y sale con 1. Si no, imprime `✔ Ningún slug publicado cambió`.

- [ ] **Step 6: Check it against the real catalog.** Run: `npx tsx scripts/publicar/slugs-cambiados.ts data/catalog.json`. Expected: `✔ Ningún slug publicado cambió`, con código 0.

- [ ] **Step 7: Commit.**

```bash
git add scripts/publicar/slugs.ts scripts/publicar/slugs.test.ts scripts/publicar/slugs-cambiados.ts
git commit -m "feat(publicar): frenar la publicación si cambia un slug sin redirección"
```

### Task 3: Reglas de la revisión previa (Apps Script, probadas en Node)

**Files:**
- Create: `docs/apps-script/revision-catalogo.gs`. Es JavaScript plano, sin `import` ni `export`. Las funciones van como `function` y las constantes como `var`, para que `vm` las exponga.
- Test: `scripts/publicar/revision-catalogo.test.ts`. Carga el `.gs` con `vm.runInContext(readFileSync(...), vm.createContext({}))` y toma las funciones del contexto.

**Interfaces:**
- Produces (globales del script):
  - `var UMBRALES = { cambioPrecio: 0.5, precioMinimoCents: 1000, bajasMaximas: 10 }`.
  - `var HOJAS_IGNORADAS = ["INSTRUCCIONES", "LISTAS"]`.
  - `formatoQ(cents: number): string`. Da la misma salida que `formatQ` de `lib/format/precio.ts`. Se escribe sin `Intl`: miles con coma, `toFixed(2)` y `"Q "`.
  - `filasDeHoja(hoja: string, valores: unknown[][]): { filas: FilaLibro[]; faltantes: string[] }`. La fila 0 son los encabezados (trim y minúsculas). Lee `sku`, `nombre`, `precio`, `precio_antes`, `disponibilidad` y `activo`, y lista en `faltantes` las columnas que no están. Ignora las filas cuyo `sku` queda vacío después del trim.
  - `FilaLibro = { hoja, sku, nombre, precio, precioAntes, disponibilidad, activo }`. `precio` y `precioAntes` son el valor crudo de la celda. `activo` es `true` para `true`/`"VERDADERO"`/`"TRUE"` y `false` para `false`/`"FALSO"`/`"FALSE"`.
  - `revisarCatalogo(filas: FilaLibro[], publicados: { sku, nombre, precioCents, disponibilidad, activo }[]): Hallazgo[]`, con `Hallazgo = { sku: string; nombre: string; motivo: string }`.
  - Reglas:
    - Las filas con `activo === false` no pasan por las reglas 1–3.
    - Un precio que no es número da el motivo «el precio no es un número».
    - Regla 1: `|nuevo − publicado| / publicado > 0.5`. Motivo: `Q 2,450.00 → Q 24.50 (−99 %)`, con el porcentaje redondeado y el signo.
    - Regla 2: `Math.round(precio*100) < 1000`. Motivo: `precio menor que Q 10.00 (Q 5.00)`.
    - Regla 3: `precio_antes` es un número y `≤` precio. Motivo: `precio anterior (Q 900.00) no es mayor que el precio (Q 1,000.00)`.
    - Regla 4: se cuentan los skus publicados con `activo && disponibilidad !== "agotado"` que en el libro quedan agotados o inactivos. Si son **más de 10**, cada uno da un hallazgo con el motivo `pasa a agotado o inactivo (N en total)`.
    - Un sku que no está publicado solo pasa por las reglas 2 y 3.

- [ ] **Step 1: Write the failing tests.** Cada `test` arma filas y publicados mínimos:
  - `formatoQ` coincide con `formatQ` para `0, 8950, 245000, 1230000, 100000000`.
  - `filasDeHoja` con encabezados `[" SKU ", "Nombre", "Precio ", ...]` encuentra las columnas. Una hoja sin `precio_antes` devuelve `faltantes: ["precio_antes"]`. Las filas `["", "", ""]` se ignoran.
  - `revisarCatalogo`:
    - Precio 2450.00 → 24.50: un hallazgo con `motivo === "Q 2,450.00 → Q 24.50 (−99 %)"`.
    - 1000 → 1500 (exactamente 50 %): ningún hallazgo.
    - 1000 → 1501: un hallazgo.
    - Precio 5: un hallazgo «precio menor que Q 10.00 (Q 5.00)».
    - Precio `"2,450.00"` (texto): un hallazgo «el precio no es un número».
    - `precio_antes` 900 con precio 1000: un hallazgo. `precio_antes` vacío: ninguno.
    - 11 productos que pasan a `agotado`: 11 hallazgos. 10: ninguno.
    - Una fila con `activo` `"FALSO"` y precio 1: ninguno por regla 2.
    - Un sku nuevo con precio 1: un hallazgo por regla 2 y ninguno por regla 1.

- [ ] **Step 2: Run them and confirm they fail.** Run: `node --no-warnings --test scripts/publicar/revision-catalogo.test.ts`. Expected: FAIL, porque el archivo no existe.

- [ ] **Step 3: Implement the functions in `docs/apps-script/revision-catalogo.gs`.** Lleva un encabezado con el formato de `quote-log.gs`: qué es, que no corre desde el repo, y que se pega como un segundo archivo del proyecto de Apps Script del libro.

- [ ] **Step 4: Run the tests and confirm they pass.** Expected: PASS. Correr también `npm run test` para confirmar que el glob `**/*.test.ts` la toma.

- [ ] **Step 5: Commit.**

```bash
git add docs/apps-script/revision-catalogo.gs scripts/publicar/revision-catalogo.test.ts
git commit -m "feat(publicar): reglas de la revisión previa de precios del catálogo"
```

### Task 4: Botones de los libros (Apps Script)

**Files:**
- Create: `docs/apps-script/publicar-catalogo.gs`
- Create: `docs/apps-script/publicar-vehiculos.gs`

**Interfaces:**
- Consumes: `revisarCatalogo`, `filasDeHoja`, `formatoQ` y `HOJAS_IGNORADAS` (Tarea 3, mismo proyecto de Apps Script). Los workflows `publicar-catalogo.yml` y `publicar-vehiculos.yml` (Tarea 5).
- Produces: el menú «Sonoro» con «Publicar catálogo» o «Publicar vehículos».

No hay test automático: Apps Script corre fuera de Node. Se prueba en la Tarea 7.

- [ ] **Step 1: Write `publicar-vehiculos.gs`.**
  - `onOpen()` agrega el menú `Sonoro → Publicar vehículos`.
  - `publicarVehiculos()` pide confirmación con `ui.alert("¿Publicar los vehículos en el sitio?", YES_NO)` y llama a `lanzarProceso_("publicar-vehiculos.yml")`.
  - `lanzarProceso_(archivo)`:
    - Hace `UrlFetchApp.fetch("https://api.github.com/repos/B4rr13nt0s/sonoro/actions/workflows/" + archivo + "/dispatches", { method: "post", contentType: "application/json", payload: JSON.stringify({ ref: "main" }), headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, muteHttpExceptions: true })`.
    - Con 204, muestra el texto fijo de Global Constraints y el enlace `https://github.com/B4rr13nt0s/sonoro/actions/workflows/<archivo>`.
    - Con 401 o 403: «El token de GitHub venció o no tiene permiso: créalo de nuevo (docs/publicar-catalogo.md).»
    - Sin `GITHUB_TOKEN` en las propiedades: «Falta configurar GITHUB_TOKEN en las propiedades del script.»
    - Con otro código: el código y el cuerpo.
  - El encabezado sigue el formato de `quote-log.gs`, con la instalación paso a paso.

- [ ] **Step 2: Write `publicar-catalogo.gs`.**
  - `onOpen()` agrega `Sonoro → Publicar catálogo`.
  - `publicarCatalogo()`:
    1. Junta `filasDeHoja` de todas las hojas que no están en `HOJAS_IGNORADAS`.
    2. Baja el catálogo publicado (la URL de raw de Global Constraints) con `muteHttpExceptions`.
    3. Si la descarga falla: «No se pudo leer el catálogo publicado. ¿Publicar sin revisión?» con YES_NO.
    4. Si no, corre `revisarCatalogo`. Las columnas `faltantes` se suman como hallazgos (`la hoja X no tiene la columna Y`).
    5. Sin hallazgos: confirmación «¿Publicar el catálogo en el sitio?» y `lanzarProceso_("publicar-catalogo.yml")`.
    6. Con hallazgos: un diálogo modal de `HtmlService` titulado «Revisa estos datos antes de publicar», con una tabla de nombre, código y motivo, y dos botones. «Revisar» cierra con `google.script.host.close()`. «Publicar igual» llama a `google.script.run.withSuccessHandler(cerrar).publicarIgual()`.
  - `publicarIgual()` llama a `lanzarProceso_("publicar-catalogo.yml")`.
  - `lanzarProceso_` es la misma función de `publicar-vehiculos.gs`, copiada, porque cada libro es un proyecto aparte.
  - Todo texto del libro que va dentro del HTML se escapa.

- [ ] **Step 3: Check the syntax.** Run: `node --check docs/apps-script/publicar-catalogo.gs` y lo mismo para el de vehículos. Si `--check` rechaza la extensión, copia a un `.js` temporal en el scratchpad. Expected: sin errores.

- [ ] **Step 4: Commit.**

```bash
git add docs/apps-script/publicar-catalogo.gs docs/apps-script/publicar-vehiculos.gs
git commit -m "feat(publicar): menú Sonoro con los botones de publicar en cada libro"
```

### Task 5: Procesos de GitHub Actions

**Files:**
- Create: `.github/workflows/publicar-catalogo.yml`
- Create: `.github/workflows/publicar-vehiculos.yml`

**Interfaces:**
- Consumes: `scripts/publicar/bajar-libro.ts` (Tarea 1) y `scripts/publicar/slugs-cambiados.ts` (Tarea 2).

- [ ] **Step 1: Write `publicar-catalogo.yml`.**
  - `name: Publicar catálogo`, `on: workflow_dispatch`, con la concurrencia y los permisos de Global Constraints.
  - Un job `publicar` en `ubuntu-latest`.
  - Pasos:
    1. `actions/checkout@v4`.
    2. `actions/setup-node@v4` con Node 22 y caché de npm.
    3. `npm ci`.
    4. `cp data/catalog.json "$RUNNER_TEMP/catalog-antes.json"`.
    5. `npx tsx scripts/publicar/bajar-libro.ts catalogo`, con `env` desde los secretos.
    6. `npm run import:catalog`.
    7. `npm run import:vehiculos`.
    8. `npx tsx scripts/publicar/slugs-cambiados.ts "$RUNNER_TEMP/catalog-antes.json"`.
    9. `npm run test`.
    10. Un paso `if: always()` que copia al `$GITHUB_STEP_SUMMARY` cada `reports/*.md` que exista, con un título por archivo.
    11. Un paso de commit:
        - `git add data/`. Si `git diff --cached --quiet`, escribe «Sin cambios en el catálogo» en el resumen y termina.
        - Si no, configura `user.name "github-actions[bot]"` y `user.email "41898282+github-actions[bot]@users.noreply.github.com"`, hace commit con el mensaje de Global Constraints y `git push origin HEAD:main`.

- [ ] **Step 2: Write `publicar-vehiculos.yml`.**
  - `name: Publicar vehículos`, misma estructura.
  - Pasos: `bajar-libro.ts vehiculos`, `npm run import:vehiculos`, `npm run test`, el resumen, y el commit con «Sin cambios en los vehículos» o su mensaje.
  - Sin la copia de `catalog-antes` y sin el freno de slugs.

- [ ] **Step 3: Check the syntax.** Run: `npx prettier --check .github/workflows/publicar-*.yml`. Expected: pasa, o se formatea con `--write` y se vuelve a revisar. Prettier falla si el YAML es inválido.

- [ ] **Step 4: Rehearse the steps locally, without download or push.** Run, en orden: `npm run import:catalog`, `npm run import:vehiculos`, `npx tsx scripts/publicar/slugs-cambiados.ts data/catalog.json` y `npm run test`. Expected: todo en verde y `git status --short data/` vacío, porque es el mismo libro del repo.

- [ ] **Step 5: Commit.**

```bash
git add .github/workflows/publicar-catalogo.yml .github/workflows/publicar-vehiculos.yml
git commit -m "feat(publicar): procesos de GitHub que importan y publican cada libro"
```

### Task 6: Guía de configuración y CLAUDE.md

**Files:**
- Create: `docs/publicar-catalogo.md`
- Modify: `CLAUDE.md`, § Fuente de verdad (después del diagrama)

- [ ] **Step 1: Write `docs/publicar-catalogo.md`.** Pasos numerados para hacer una sola vez:
  1. Google Cloud: crear un proyecto, activar la Drive API, crear la cuenta de servicio y su clave JSON.
  2. Compartir SONORO_CATALOGO y SONORO_VEHICULOS con el correo de la cuenta de servicio, como lector.
  3. Crear el token fine-grained: solo `B4rr13nt0s/sonoro`, solo Actions: read & write, con vencimiento de 1 año.
  4. Cargar en GitHub (Settings → Secrets → Actions) los tres secretos de Global Constraints. El ID de cada libro es el que aparece en su URL, entre `/d/` y `/edit`.
  5. En cada libro: Extensiones → Apps Script, pegar sus archivos (el catálogo lleva `revision-catalogo.gs` y `publicar-catalogo.gs`; vehículos, `publicar-vehiculos.gs`) y guardar `GITHUB_TOKEN` en Configuración del proyecto → Propiedades del script.
  6. Activar en GitHub los correos de Actions para ejecuciones fallidas.
  7. Qué hacer cuando vence el token.

  Al final, una sección «Qué revisa el botón del catálogo» con los cuatro umbrales y dónde cambiarlos (`UMBRALES` en `revision-catalogo.gs`, que hay que volver a pegar).

- [ ] **Step 2: Update `CLAUDE.md` § Fuente de verdad.** Un párrafo que diga:
  - Cada libro tiene su botón «Sonoro → Publicar …», que lanza `publicar-catalogo.yml` o `publicar-vehiculos.yml`.
  - El libro de Sheets manda: cada pulsación sobrescribe su `.xlsx`.
  - El del catálogo revisa antes los precios sospechosos (en el libro, contra el `catalog.json` de `main`) y corre también el importador de vehículos y el freno de slugs.
  - Los push del proceso no disparan `ci.yml`.
  - El camino manual sigue valiendo.
  - Los `.gs` de `docs/apps-script/` se vuelven a pegar a mano al cambiarlos.
  - Enlace a `docs/publicar-catalogo.md` y al diseño.

- [ ] **Step 3: Commit.**

```bash
git add docs/publicar-catalogo.md CLAUDE.md
git commit -m "docs: guía para configurar los botones de publicar y su lugar en CLAUDE.md"
```

### Task 7: Configuración y prueba real (con Byron)

Esta tarea necesita a Byron. Las cuentas, las claves y los tokens los crea él siguiendo `docs/publicar-catalogo.md`. Quien implementa no maneja ninguna clave.

- [ ] **Step 1:** Push de la rama a `main`, con el visto bueno de Byron. Los workflows solo se pueden lanzar cuando están en la rama por defecto.
- [ ] **Step 2:** Byron completa la guía, pasos 1 a 6.
- [ ] **Step 3: Prueba sin cambios.** Con los libros iguales al repo, Byron pulsa «Publicar vehículos». Expected: la ejecución sale en verde y el resumen dice «Sin cambios en los vehículos». No hay commit nuevo en `main`.
- [ ] **Step 4: Prueba de la revisión.** En el libro, Byron cambia un precio a 1 en una fila activa y pulsa «Publicar catálogo». Expected: aparece el diálogo con ese producto y «precio menor que Q 10.00 (Q 1.00)». Pulsa «Revisar» y no se lanza ningún proceso. Después restaura el precio.
- [ ] **Step 5: Publicación real.** Byron hace un cambio legítimo y chico (por ejemplo, la disponibilidad de un producto) y pulsa «Publicar catálogo». Expected: no aparece el diálogo, la ejecución sale en verde, hay un commit `datos: publica el catálogo desde Google Sheets` en `main`, Vercel termina el deploy y la ficha del producto muestra el cambio.
