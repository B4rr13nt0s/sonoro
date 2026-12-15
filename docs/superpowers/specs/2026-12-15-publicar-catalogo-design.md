# Publicar el catálogo desde Google Sheets — diseño

15 de diciembre de 2026. Primera etapa de la «plataforma para editar el catálogo»: el libro de Google Sheets
sigue siendo la superficie de edición, y publicarlo deja de requerir la computadora de Byron.

## Para qué

Hoy, cambiar un precio o marcar algo agotado exige: descargar SONORO_CATALOGO como `.xlsx`, copiarlo a
`data/source/catalogo.xlsx`, correr `npm run import:catalog`, hacer commit y push. Solo se puede desde la
computadora con el repo. Byron quiere editar el libro desde cualquier lugar (incluido el celular) y publicar
con un botón, sin revisar un diff antes: **botón → publica directo**.

## Objetivos

- Un menú **«Sonoro → Publicar catálogo»** dentro de SONORO_CATALOGO (y el mismo en SONORO_VEHICULOS) que
  dispara la publicación.
- La publicación baja los DOS libros, corre los dos importadores y las pruebas, y si todo pasa guarda el
  resultado en `main`; Vercel publica como con cualquier push.
- Si algo falla, no se publica nada y Byron se entera del error de la fila sin abrir una terminal.
- El mismo proceso se puede lanzar a mano desde GitHub (página o app), por si el libro no está a mano.

## Fuera de esta etapa

- **Fotos.** Siguen con `assets/productos/` + `npm run fotos:subir` en la computadora. Segunda etapa (carpeta
  de Drive), con su propio diseño: requiere el token de Blob en GitHub y no cubre el recorte de sombras.
- Editar productos desde el sitio, un panel `/admin`, una base de datos.
- Llevar existencias en unidades: el sitio solo conoce `disponibilidad`.
- Publicación programada (cada X horas). Solo botón.

## Lo que no puede pasar (anti-objetivos)

- Que una publicación automática salte alguna protección del importador: filas que desaparecen
  (`skus-publicados.json`), sku/slug duplicados, filas rechazadas. **El importador no se toca**; el proceso
  solo reemplaza la descarga manual.
- Que se publique un catálogo a medias: si falla cualquiera de los dos importadores o las pruebas, no se
  guarda ningún archivo en `main`.
- Que la clave guardada en el libro sirva para cambiar código del repo.
- Que el repositorio deje de ser la fuente de los datos publicados (por eso se descartó que Vercel leyera el
  libro al compilar; ver Enfoques).

## Enfoques considerados

- **A. Proceso en GitHub Actions + botón en el libro (elegido).** Apps Script en el libro avisa a GitHub;
  GitHub baja, importa, prueba y guarda. Trae el botón donde se edita. Costo: una clave de GitHub guardada
  en el proyecto de Apps Script.
- **B. El mismo proceso, botón solo en GitHub.** Sin clave en el libro, pero hay que salir del libro para
  publicar. Queda incluido igual: el proceso también se lanza desde GitHub.
- **C. Vercel lee el libro al compilar (descartado).** Los datos importados dejarían de guardarse en Git:
  `skus-publicados.json` no crecería (se pierde la protección contra filas borradas), y se pierden el
  historial de `catalogo.csv` y la base del diff de precios.

## Cómo funciona

### 1. El botón (Apps Script, `docs/apps-script/publicar-catalogo.gs`)

- Un script ligado a cada libro agrega el menú «Sonoro → Publicar catálogo» (`onOpen`).
- Al pulsarlo pide confirmación («¿Publicar el catálogo en el sitio?»), luego llama a la API de GitHub:
  `POST /repos/B4rr13nt0s/sonoro/actions/workflows/publicar-catalogo.yml/dispatches` con `ref: main`.
- La clave es un **token de acceso personal fine-grained**, limitado a este repositorio y con un solo
  permiso, **Actions: read & write**: puede lanzar el proceso, no puede escribir código. Vive en las
  Propiedades del script (`GITHUB_TOKEN`), nunca en el código. Expira según lo que Byron elija al crearlo
  (recomendado: 1 año); el script dice claramente si GitHub lo rechaza por vencido.
- Respuesta en el libro: un aviso «Publicación iniciada. En unos minutos está en el sitio; si falla te llega
  un correo.» con el enlace a la lista de ejecuciones del proceso en GitHub.
- Como el script de la hoja «Chat», se pega a mano en el editor de Apps Script de cada libro; el archivo del
  repo es la copia de referencia.

### 2. El proceso (`.github/workflows/publicar-catalogo.yml`)

- Disparadores: `workflow_dispatch` (lo usa el botón y la página de GitHub). Nada más.
- `concurrency: publicar-catalogo` sin cancelar la que corre: dos pulsaciones seguidas se publican en orden.
- `permissions: contents: write` e `issues: write` (solo este proceso; el CI sigue en `read`).
- Pasos:
  1. Checkout de `main`, Node 22, `npm ci`.
  2. **Bajar los libros** con `scripts/publicar/bajar-libros.ts`: exporta cada Sheet como `.xlsx` con la
     API de Drive (`files.export`, mime de xlsx) usando una **cuenta de servicio** de Google Cloud, y los
     escribe en `data/source/catalogo.xlsx` y `data/source/vehiculos.xlsx`. Es el mismo archivo que da
     «Descargar → .xlsx» en Sheets, así que el importador lo lee igual (textos, números, fechas).
  3. `npm run import:catalog` y luego `npm run import:vehiculos` (el mismo orden del build).
  4. **Freno de slugs** (`scripts/publicar/slugs-cambiados.ts`, fuera del importador): compara el
     `catalog.json` de antes y el de después, sku por sku, y falla si un slug ya publicado cambió y no tiene
     su redirección en `next.config.ts`. El importador solo lo alerta, pero un slug publicado nunca cambia sin
     301 (CLAUDE.md § Mantenimiento) y este proceso no puede escribir esa redirección: se hace a mano en un
     commit aparte y después se vuelve a pulsar. *(Decisión del diseño.)*
  5. `npm run test` (unitarias, incluidas las que corren contra el catálogo real: conteos, búsquedas,
     destacados, fotos del manifiesto).
  6. Si no cambió ningún archivo: termina en verde con «Sin cambios en el catálogo».
  7. Si cambió: commit de **solo** `data/` (incluidos los dos `.xlsx` y `catalogo.csv`) como
     `github-actions[bot]`, mensaje `datos: publica el catálogo desde Google Sheets`, y push a `main`.
- Secretos de GitHub: `GOOGLE_SERVICE_ACCOUNT_JSON` (la clave de la cuenta de servicio),
  `SHEET_ID_CATALOGO`, `SHEET_ID_VEHICULOS`. La cuenta de servicio tiene acceso de **lector** a los dos
  libros (se comparten con su correo) y nada más.

### 3. Cuando falla

- Cualquier paso que falla detiene el proceso antes del commit: `main` y el sitio quedan como estaban.
- `reports/` está en `.gitignore`, así que los reportes (`import-errors.md`, `vehiculos-errores.md`,
  `price-diff.md`) se copian al **resumen de la ejecución** (`$GITHUB_STEP_SUMMARY`), que se lee en la página
  del proceso y en la app de GitHub. En una publicación exitosa el resumen lleva el diff de precios: es la
  forma de ver qué cambió sin revisar antes.
- Aviso: GitHub manda por correo los procesos fallidos a quien los lanzó (el dueño del token). Byron debe
  tener activas las notificaciones de Actions «solo fallidos».
- Si el push choca porque `main` avanzó durante la ejecución, falla con ese mensaje; se vuelve a pulsar.

### 4. Aviso de precios que cambian mucho

- Decisión de Byron: **se publica igual, pero avisa.** No frena la publicación.
- Después de un push, `scripts/publicar/precios-grandes.ts` compara el `precioCents` de antes y el de
  después de cada sku y lista los que subieron o bajaron **más de 50 %** (umbral en una constante, decisión
  del diseño), con nombre, código, precio anterior y nuevo en `formatQ`.
- Si hay alguno, el proceso **abre un issue en GitHub** («Revisar precios: cambios de más de 50 %») con esa
  lista y el enlace a la ejecución. GitHub manda por correo los issues nuevos al dueño del repo, así que el
  aviso llega aunque la ejecución salió en verde. La misma lista va arriba en el resumen de la ejecución.
  El proceso necesita además `issues: write`.
- Si el precio estaba mal, se corrige en el libro y se vuelve a pulsar; el issue se cierra a mano.

### 5. El libro de Google Sheets manda

- Cada pulsación sobrescribe los dos `.xlsx` del repo con lo que hay en Sheets. El `.xlsx` local nunca fue
  una fuente aparte (siempre era una descarga del libro), así que no se compara antes de sobrescribir:
  quien quiera un cambio en el catálogo lo hace en el libro. El camino manual sigue sirviendo para probar en
  local. *(Decisión del diseño.)*

### 6. Después del push

- Vercel publica `main` como siempre (su build vuelve a importar desde los `.xlsx` ya guardados). El repo es
  público, así que Vercel publica también commits de `github-actions[bot]`; la primera publicación real
  confirma que el deploy salió. *(Comprobado: repo público.)*
- Un push hecho con el token del proceso **no dispara el CI** (`ci.yml`): por eso las pruebas unitarias van
  dentro del proceso. e2e y Lighthouse no corren aquí: tardan ~15 min y un cambio de datos rara vez los
  rompe; si se quisieran, sería un cambio aparte.

## Qué cambia en la documentación

- `CLAUDE.md` § Fuente de verdad: el diagrama suma «Publicar catálogo (botón) → GitHub Actions»; el camino
  manual (`npm run import:catalog` local) sigue valiendo.
- Una guía corta de configuración única (`docs/publicar-catalogo.md`): crear la cuenta de servicio y
  compartirle los libros, crear el token fine-grained, cargar los secretos, pegar el Apps Script.

## Lo que queda al constructor

- La librería para la API de Drive (`googleapis` o una llamada `fetch` con JWT firmado a mano); preferir la
  que menos dependencias sume.
- Redacción exacta de los avisos del libro y del resumen.
- Si `bajar-libros.ts` lleva test, cómo aislarlo de la red.
