# Publicar el catálogo y los vehículos desde Google Sheets: diseño

15 de diciembre de 2026. Primera etapa de la «plataforma para editar el catálogo». Los libros de Google Sheets
siguen siendo donde se edita, y publicarlos deja de requerir la computadora de Byron.

## Para qué

Hoy, para cambiar un precio o marcar algo agotado, hay que descargar SONORO_CATALOGO como `.xlsx`, copiarlo a
`data/source/catalogo.xlsx`, correr `npm run import:catalog`, hacer commit y push. Solo se puede desde la
computadora con el repo. Byron quiere editar desde cualquier lugar (también desde el celular) y publicar con un
botón, sin revisar un diff. Antes de publicar, el libro revisa los datos que parecen errores de dedo y se los
muestra **en el momento**.

## Objetivos

- **Un botón por libro.** En SONORO_CATALOGO, el menú «Sonoro → Publicar catálogo». En SONORO_VEHICULOS,
  «Sonoro → Publicar vehículos». Cada uno baja y publica solo su libro.
- **Revisión previa en el libro (solo catálogo).** Al pulsar el botón, el script compara el libro con lo
  publicado. Si algo parece un error, lo muestra en una ventana y espera la respuesta antes de publicar.
- Si todo se ve bien, o si Byron confirma, GitHub importa, prueba y guarda el resultado en `main`. Vercel
  publica como con cualquier push.
- Si falla la importación o una prueba, no se publica nada y Byron recibe el error de la fila sin abrir una
  terminal.
- Cada proceso también se puede lanzar a mano desde GitHub (la página o la app), por si el libro no está a mano.

## Fuera de esta etapa

- **Fotos.** Siguen pasando por `assets/productos/` y `npm run fotos:subir` en la computadora. Van en una
  segunda etapa (carpeta de Drive), con su propio diseño: requieren el token de Blob en GitHub y no cubren el
  recorte de sombras.
- Editar productos desde el sitio, un panel `/admin` o una base de datos.
- Llevar existencias en unidades: el sitio solo conoce `disponibilidad`.
- Publicar de forma programada. Solo hay botón.
- Revisión previa del libro de vehículos: el importador de vehículos ya rechaza lo inválido.

## Lo que no puede pasar

- Que una publicación automática se salte alguna protección del importador: filas que desaparecen
  (`skus-publicados.json`), sku o slug duplicados, filas rechazadas. **Los importadores no se tocan.** Los
  procesos solo reemplazan la descarga manual.
- Que se publique un catálogo a medias: si falla un importador o una prueba, no entra ningún archivo a `main`.
- Que la clave guardada en el libro sirva para cambiar código del repo.
- Que el repositorio deje de ser la fuente de los datos publicados.
- Que un cambio del catálogo rompa el build de Vercel por el lado de vehículos (ver § 2).

## Enfoques considerados

**Disparador**

- **A. Proceso en GitHub Actions con el botón en el libro (elegido).** Trae el botón al lugar donde se edita. El
  costo es una clave de GitHub guardada en el proyecto de Apps Script.
- **B. Botón solo en GitHub.** No hay clave en el libro, pero hay que salir del libro para publicar. Queda
  incluido de todas formas: los procesos también se lanzan desde GitHub.
- **C. Que Vercel lea el libro al compilar (descartado).** Los datos importados dejarían de guardarse en Git.
  `skus-publicados.json` ya no crecería, con lo que se pierde la protección contra filas borradas, y se
  perderían también el historial de `catalogo.csv` y la base del diff de precios.

**Revisión previa**

- **En el libro, al pulsar (elegido).** El aviso llega en segundos, en la misma pantalla, y no se publica nada
  hasta responder. El costo es que el script lee las hojas por el nombre de sus columnas.
- **En GitHub, en dos pasos (descartado).** No duplica lógica, pero el aviso tarda 2 o 3 minutos, llega por
  correo y obliga a pulsar un segundo botón, «Publicar sin revisar».
- **Avisar después de publicar con un issue (descartado por Byron).** El error ya estaría en el sitio.

## Cómo funciona

### 1. Los botones (Apps Script)

Son dos archivos de referencia en el repo: `docs/apps-script/publicar-catalogo.gs` y
`docs/apps-script/publicar-vehiculos.gs`. Se pegan a mano en el editor de Apps Script de cada libro, igual que
el script de la hoja «Chat».

- `onOpen` agrega el menú «Sonoro» con su opción.
- **Publicar vehículos:** pide confirmación y lanza el proceso.
- **Publicar catálogo:** corre la revisión previa (§ 1.1). Si no encuentra nada, pide confirmación y lanza el
  proceso. Si encuentra algo, muestra la ventana de avisos.
- Para lanzar el proceso hace
  `POST /repos/B4rr13nt0s/sonoro/actions/workflows/<archivo>.yml/dispatches` con `ref: main`.
- La clave es un **token de acceso personal fine-grained**, limitado a este repositorio y con un solo
  permiso: **Actions: read & write**. Con él se puede lanzar un proceso, pero no escribir código. Vive en las
  Propiedades del script (`GITHUB_TOKEN`) de cada libro, nunca en el código. Byron elige su vencimiento al
  crearlo (recomendado: 1 año). Si GitHub lo rechaza, el script dice claramente que hay que renovarlo.
- Después de lanzar el proceso, el libro muestra: «Publicación iniciada. En unos minutos está en el sitio; si
  falla te llega un correo.», con el enlace a las ejecuciones de ese proceso en GitHub.

#### 1.1 Revisión previa del catálogo

- **Contra qué compara:** el catálogo publicado, `data/catalog.json` de `main`, que se lee por
  `raw.githubusercontent.com` (el repo es público). Puede tener hasta ~5 minutos de caché: alcanza, porque
  compara contra lo publicado, no contra el último segundo. Si no se puede leer, el script lo dice y pregunta
  si publicar sin revisión.
- **Cómo lee el libro:** recorre cada hoja de producto (todas menos `INSTRUCCIONES` y `LISTAS`) y ubica las
  columnas `sku`, `nombre`, `precio`, `precio_antes`, `disponibilidad` y `activo` **por el nombre del
  encabezado**, no por su posición. Si a una hoja le falta alguna, lo avisa como un hallazgo más.
- **Qué considera sospechoso** (propuesta del diseño, que Byron no corrigió):
  1. Un precio que sube o baja **más de 50 %** respecto del publicado.
  2. Un precio **menor que Q 10.00**.
  3. Un `precio_antes` **menor o igual que el precio**: saldría tachado un precio que no es más alto.
  4. **Más de 10 productos** que pasan a `agotado` o a `activo = FALSO` en una sola publicación.
  - Los umbrales (50 %, Q 10.00, 10) van en constantes al principio del script.
  - Un sku nuevo (que no está publicado) solo pasa por las reglas 2 y 3.
- **La ventana:** una lista con nombre, código, el valor publicado y el nuevo en el formato de precios del
  sitio (`Q 2,450.00 → Q 24.50 (−99 %)`) y el motivo. Tiene dos botones: «Revisar» (cierra y no publica) y
  «Publicar igual» (lanza el proceso).
- No reemplaza al importador: los errores de formato, obligatorios y listas los sigue detectando él, en GitHub.

### 2. Los procesos (`.github/workflows/`)

Hay dos archivos: `publicar-catalogo.yml` y `publicar-vehiculos.yml`. Los dos comparten esto:

- Se disparan solo con `workflow_dispatch`.
- `concurrency: publicar-datos`, compartida y sin cancelar la que corre: dos pulsaciones (incluso de libros
  distintos) se publican en orden y no chocan en el push.
- `permissions: contents: write`, solo en estos procesos. El CI sigue en `read`.
- Pasos comunes: checkout de `main`, Node 22, `npm ci`.
- Secretos de GitHub: `GOOGLE_SERVICE_ACCOUNT_JSON`, `SHEET_ID_CATALOGO` y `SHEET_ID_VEHICULOS`. La cuenta de
  servicio tiene acceso de **lector** a los dos libros (se le comparten a su correo) y a nada más.

Para bajar un libro, `scripts/publicar/bajar-libro.ts <catalogo|vehiculos>` lo exporta como `.xlsx` con la API
de Drive (`files.export`) y lo escribe en `data/source/`. Es el mismo archivo que da «Descargar → .xlsx» en
Sheets, así que el importador lo lee igual.

**Publicar catálogo**

1. Bajar `catalogo.xlsx`.
2. `npm run import:catalog`.
3. `npm run import:vehiculos` **con el `vehiculos.xlsx` que ya está en el repo**. El importador de vehículos
   valida los accesorios (OEMBKT60, OEMBKT69, KSM-8) contra el catálogo nuevo, y el build de Vercel lo corre.
   Si un cambio del catálogo rechaza filas de vehículos, tiene que fallar acá y no en Vercel.
4. **Freno de slugs** (`scripts/publicar/slugs-cambiados.ts`, fuera del importador). Compara sku por sku el
   `catalog.json` de antes y el de después, y falla si un slug ya publicado cambió y no tiene su redirección en
   `next.config.ts`. Un slug publicado nunca cambia sin 301 (CLAUDE.md § Mantenimiento), y este proceso no
   puede escribirla. La redirección se agrega a mano en un commit aparte y luego se vuelve a pulsar.
   *(Decisión del diseño.)*
5. `npm run test`: las pruebas unitarias, incluidas las que corren contra el catálogo real.
6. Si no cambió ningún archivo, termina en verde con «Sin cambios en el catálogo».
7. Si cambió, commit de **solo** `data/` como `github-actions[bot]`, con el mensaje
   `datos: publica el catálogo desde Google Sheets`, y push a `main`.

**Publicar vehículos**

1. Bajar `vehiculos.xlsx`.
2. `npm run import:vehiculos`, que valida contra el `catalog.json` del repo.
3. `npm run test`.
4. Si no hay cambios, termina igual que el del catálogo. Si los hay, commit de solo `data/` con
   `datos: publica los vehículos desde Google Sheets` y push.

### 3. Cuando falla

- Cualquier paso que falla detiene el proceso antes del commit: `main` y el sitio quedan como estaban.
- `reports/` está en `.gitignore`, así que los reportes (`import-errors.md`, `vehiculos-errores.md`,
  `price-diff.md`) se copian al **resumen de la ejecución** (`$GITHUB_STEP_SUMMARY`). Ese resumen se puede leer
  en la página del proceso y en la app de GitHub. Cuando la publicación sale bien, el resumen del catálogo
  lleva el diff de precios.
- GitHub manda por correo los procesos fallidos a quien los lanzó, que es el dueño del token. Byron tiene que
  tener activas las notificaciones de Actions para los fallidos.
- Si el push choca porque `main` avanzó durante la ejecución, falla con ese mensaje y se vuelve a pulsar.

### 4. El libro de Google Sheets manda

- Cada pulsación sobrescribe el `.xlsx` de su libro con lo que hay en Sheets. El `.xlsx` local nunca fue una
  fuente aparte (siempre fue una descarga del libro), así que no se compara antes de sobrescribirlo. El camino
  manual sigue sirviendo para probar en local. *(Decisión del diseño.)*

### 5. Después del push

- Vercel publica `main` como siempre: su build vuelve a importar desde los `.xlsx` ya guardados. Como el repo
  es público, Vercel publica también los commits de `github-actions[bot]`. La primera publicación real confirma
  que el deploy salió.
- Un push hecho con el token del proceso **no dispara el CI** (`ci.yml`). Por eso las pruebas unitarias van
  dentro de cada proceso. e2e y Lighthouse no corren acá: tardan unos 15 minutos y un cambio de datos rara vez
  los rompe.

## Qué cambia en la documentación

- `CLAUDE.md` § Fuente de verdad: el diagrama suma los dos botones y la revisión previa. El camino manual
  (`npm run import:catalog` en local) sigue valiendo.
- Una guía corta de configuración única, `docs/publicar-catalogo.md`: crear la cuenta de servicio y
  compartirle los libros, crear el token fine-grained, cargar los secretos y pegar los dos Apps Script.

## Lo que queda al constructor

- La librería para la API de Drive: `googleapis` o un `fetch` con un JWT firmado a mano. Preferir la que sume
  menos dependencias.
- Redacción exacta de las ventanas del libro y del resumen.
- Cómo probar `bajar-libro.ts` y la revisión previa sin red. Conviene separar las reglas en funciones puras que
  se puedan probar fuera de Apps Script.
