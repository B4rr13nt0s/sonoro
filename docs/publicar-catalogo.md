# Publicar el catálogo y los vehículos desde Google Sheets

Cada libro tiene su botón: **Sonoro → Publicar catálogo** en SONORO_CATALOGO y **Sonoro → Publicar
vehículos** en SONORO_VEHICULOS. El botón lanza un proceso de GitHub que baja el libro, lo importa, corre las
pruebas y, si todo pasa, publica en unos minutos. Si algo falla no se publica nada y llega un correo de GitHub.
El reporte del error se lee en la página de la ejecución.

Diseño: `docs/superpowers/specs/2026-12-15-publicar-catalogo-design.md`.

## Configuración (una sola vez)

### 1. Cuenta de servicio de Google (para que GitHub pueda leer los libros)

1. Entra a [console.cloud.google.com](https://console.cloud.google.com) con la cuenta dueña de los libros y
   crea un proyecto (por ejemplo, «sonoro-publicar»).
2. En **APIs y servicios → Biblioteca**, busca **Google Drive API** y actívala.
3. En **IAM y administración → Cuentas de servicio**, crea una cuenta (por ejemplo, «publicar-catalogo»). No
   le des ningún rol.
4. Abre la cuenta y ve a **Claves → Agregar clave → Crear clave nueva → JSON**. Se descarga un archivo
   `.json`. Guárdalo solo hasta el paso 3 de esta guía y después bórralo: es una contraseña.
5. Copia el correo de la cuenta (termina en `@…iam.gserviceaccount.com`).

### 2. Compartir los libros con la cuenta de servicio

En SONORO_CATALOGO y en SONORO_VEHICULOS: **Compartir**, pega el correo del paso anterior, elige **Lector** y
desmarca «Notificar».

### 3. Secretos en GitHub

En [github.com/B4rr13nt0s/sonoro](https://github.com/B4rr13nt0s/sonoro), ve a **Settings → Secrets and
variables → Actions → New repository secret** y crea estos tres:

| Nombre                        | Valor                                                                  |
| ----------------------------- | ---------------------------------------------------------------------- |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | El contenido completo del `.json` del paso 1                           |
| `SHEET_ID_CATALOGO`           | El ID de SONORO_CATALOGO: en su URL, lo que va entre `/d/` y `/edit`   |
| `SHEET_ID_VEHICULOS`          | El ID de SONORO_VEHICULOS, sacado igual                                |

Ahora sí, borra el `.json` de tu computadora.

### 4. Token de GitHub (para que el botón del libro pueda lanzar el proceso)

1. En GitHub ve a **Settings (tu perfil) → Developer settings → Personal access tokens → Fine-grained tokens →
   Generate new token**.
2. Nombre: «Botón de los libros». Vencimiento: 1 año. Anota la fecha.
3. **Repository access → Only select repositories →** `B4rr13nt0s/sonoro`.
4. **Permissions → Repository permissions → Actions: Read and write.** Ningún otro permiso: con este token se
   puede lanzar un proceso, pero no cambiar código.
5. Genera el token y cópialo.

### 5. Los scripts de los libros

**SONORO_CATALOGO:**

1. **Extensiones → Apps Script.**
2. Borra el contenido de `Código.gs` y pega `docs/apps-script/publicar-catalogo.gs`.
3. Con el **+** de Archivos, crea un archivo de secuencia de comandos llamado `revision-catalogo` y pega
   `docs/apps-script/revision-catalogo.gs`.
4. **Configuración del proyecto** (el engranaje) → **Propiedades del script → Agregar propiedad**: nombre
   `GITHUB_TOKEN`, valor el token del paso 4.
5. Guarda y recarga el libro. Aparece el menú **Sonoro**. La primera vez que lo uses, Google pide permisos:
   acéptalos (el script es tuyo).

**SONORO_VEHICULOS:** lo mismo, pero con un solo archivo, `docs/apps-script/publicar-vehiculos.gs`, y su propia
propiedad `GITHUB_TOKEN` (puede ser el mismo token).

### 6. Correos de los fallos

En GitHub, ve a **Settings (tu perfil) → Notifications → Actions** y activa el correo **solo para las ejecuciones
fallidas**. Así te enteras cuando una publicación no salió.

## Uso

- **Publicar catálogo:** primero revisa el libro contra lo que está publicado. Si algo parece un error, lo
  muestra en una ventana con dos botones: **Revisar** (no publica) y **Publicar igual**. Si todo se ve bien, pide
  confirmación y publica.
- **Publicar vehículos:** pide confirmación y publica. No tiene revisión previa: el importador de vehículos ya
  rechaza lo inválido.
- Después de pulsar, el aviso trae un enlace a la ejecución en GitHub. Cuando termina en verde, el sitio se
  actualiza en unos minutos más (Vercel).
- También se puede lanzar desde GitHub, en la página o en la app: **Actions → Publicar catálogo (o vehículos) →
  Run workflow**. Así no pasa por la revisión previa.

## Qué revisa el botón del catálogo

| Aviso                                                    | Umbral   |
| -------------------------------------------------------- | -------- |
| Un precio que sube o baja respecto del publicado         | > 50 %   |
| Un precio muy bajo                                       | < Q 10.00 |
| Un precio anterior (tachado) que no es mayor que el precio | ≤ precio |
| Productos que pasan a agotado o inactivos en una sola vez | > 10     |

Las filas inactivas no se revisan por precio. Un producto nuevo solo pasa por las reglas de precio bajo y precio
anterior.

Los umbrales están en `UMBRALES`, al principio de `docs/apps-script/revision-catalogo.gs`. Para cambiarlos,
edita el archivo y vuelve a pegarlo en el libro.

## Cuando algo falla

| Qué pasó                                        | Qué hacer                                                                                                                          |
| ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| «El token de GitHub venció o no tiene permiso»   | Crea un token nuevo (paso 4) y reemplaza `GITHUB_TOKEN` en las propiedades del script de cada libro.                              |
| Llega un correo de ejecución fallida              | Abre la ejecución: el resumen trae el reporte (`import-errors.md`, `vehiculos-errores.md`). Corrige la fila en el libro y vuelve a pulsar. |
| «El slug de … cambió … y no tiene redirección 301» | Un slug publicado no cambia sin su redirección. Deja el slug como estaba, o agrega la redirección en el código y vuelve a pulsar.   |
| «La cuenta de servicio no tiene acceso al libro» | Comparte el libro con el correo de la cuenta de servicio como lector (paso 2).                                                    |
| «Sheets la convirtió en número o fecha» o «en fecha» | Selecciona la celda, ponle **Formato → Número → Texto sin formato**, vuelve a escribir el dato y pulsa de nuevo. |
| «marca "…": ¿es "…"?» | La marca está mal escrita en esa fila. Corrígela y vuelve a pulsar. Si es otra marca, hay que agregarla en el código. |
| «la celda tiene un error de la hoja (#N/A)» | Una fórmula de esa celda falla. Corrígela, o escribe el dato a mano, y pulsa de nuevo. |
| «La columna «accesorio_3» publicaría N dato(s) y hoy hay M» | Revisa que esa columna no se haya borrado en el libro. Si es a propósito, lánzalo desde GitHub con la casilla de aceptar la baja. |
| «El libro publicaría N vehículos y hoy hay M» | Revisa que no se hayan borrado filas ni cambiado «revisado». Si es a propósito, lánzalo desde GitHub con la casilla de aceptar la baja. |
| La ejecución chocó al guardar en `main`           | Otro cambio entró al mismo tiempo. Vuelve a pulsar.                                                                                |

Las fotos todavía no pasan por aquí: siguen en `assets/productos/` y `npm run fotos:preparar` (CLAUDE.md §
Pipeline de fotos).
