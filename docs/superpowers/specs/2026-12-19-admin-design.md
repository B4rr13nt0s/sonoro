# Página de administrador: cotizador y bot juntos

Aprobado por Byron el 18 de diciembre de 2026.

**Para qué.** Un solo lugar y una sola contraseña para las herramientas internas de Byron, en vez de `/cotizador` y `/bot` por separado.

**Qué se construye**

- `/admin`, con dos pestañas que son páginas: `/admin/cotizador` y `/admin/bot`. `/admin` lleva al cotizador.
- Una contraseña, `ADMIN_PASSWORD` (mínimo 12 caracteres; sin ella, 404 en las tres). Reemplaza a `COTIZADOR_PASSWORD` y `BOT_PASSWORD`. Una cookie, `admin`, con `path: /admin`.
- Entrar desde una pestaña deja en esa pestaña. Un solo «Salir».
- `/cotizador` redirige a `/admin/cotizador`. `/bot` deja de existir: nunca se publicó.

**Qué no cambia.** El cotizador (una cotización por pestaña del navegador) ni el panel del bot. Sigue sin enlaces, `noindex`, en el `Disallow` y sin el lanzador del chat.

**Alternativas**

- Dejar las dos páginas y enlazarlas: menos trabajo, pero dos contraseñas y dos entradas.
- Dos contraseñas dentro de la misma página: solo hace falta si alguien más usa el cotizador.

**Consecuencias asumidas.** Quien tenga la contraseña ve el cotizador y los chats del bot. `ADMIN_PASSWORD` se define en Vercel ANTES de publicar, o el cotizador en uso deja de abrir.

**A criterio de quien construye.** La sesión se comprueba en cada página y en cada acción, no en un layout: Next no vuelve a correr un layout al navegar entre sus páginas.
