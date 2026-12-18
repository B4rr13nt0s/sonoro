import { defineConfig, devices } from "@playwright/test";

// e2e del flujo crítico (docs/PLAN.md § Fase 8). Corre contra el build de
// producción, no `next dev` — es lo que recomiendan los propios docs de
// Next.js para e2e (node_modules/next/dist/docs/.../testing/playwright.md).
//
// SITE_URL explícito: el build corre con NODE_ENV=production, y
// lib/seo/site.ts exige SITE_URL en ese caso (falla el build si falta).
//
// NEXT_PUBLIC_WHATSAPP_NUMBER es un número FALSO, solo para este servidor
// de pruebas — el e2e nunca depende del número real del negocio ni de
// .env.local (que ni existe en CI, está en .gitignore).
const PORT = 3100;
const BASE_URL = `http://localhost:${PORT}`;
const PORT_SIN_BOT = 3101;

// Vacías por la misma razón que QUOTE_LOG_URL (abajo): sin esto, un
// `.env.local` con las credenciales reales haría que /bot leyera el Redis de
// producción y que el webhook pudiera hablar con Meta o con Claude.
const SIN_SERVICIOS_DEL_BOT = {
  KV_REST_API_URL: "",
  KV_REST_API_TOKEN: "",
  UPSTASH_REDIS_REST_URL: "",
  UPSTASH_REDIS_REST_TOKEN: "",
  WHATSAPP_ACCESS_TOKEN: "",
  WHATSAPP_PHONE_NUMBER_ID: "",
  WHATSAPP_APP_SECRET: "",
  WHATSAPP_VERIFY_TOKEN: "",
  WHATSAPP_BOT_ENABLED: "",
  ANTHROPIC_API_KEY: "",
};

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  retries: process.env.CI ? 2 : 0,
  reporter: "list",
  // Tope de workers: por defecto Playwright usa la mitad de los núcleos (8 en
  // una máquina de 16), y desde que hay más pruebas que eso corren TODAS a la
  // vez. Cada una abre su Chromium, y el carrusel 3D de la portada se dibuja
  // en software (sin GPU): con tantos a la vez, al test del carrusel de
  // menu-y-carrusel.spec.ts no le llega el procesador para crear su canvas en
  // los 20 s que se da, y el panel del chat tarda en bajar. Con 4 sobra
  // holgura y la suite sigue en ~30 s, casi todo el build.
  workers: 4,
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
  },
  // Un solo navegador — el pedido es "un test e2e", no una matriz de
  // navegadores. Se puede ampliar agregando firefox/webkit después.
  //
  // Son dos proyectos por una sola razón: carrusel-3d.spec.ts mira los
  // píxeles del canvas, que acá se dibuja por software, y graba los cuadros
  // de la entrada. Corriendo al lado de las demás les quitaba el procesador:
  // la prueba del flujo crítico —que ni pasa por la portada— fallaba una de
  // cada dos veces esperando los resultados de /buscar. `dependencies` hace
  // que esas pruebas corran DESPUÉS de todas las otras, y solo si pasaron.
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
      testIgnore: "**/carrusel-3d.spec.ts",
    },
    {
      name: "carrusel-3d",
      use: { ...devices["Desktop Chrome"] },
      testMatch: "**/carrusel-3d.spec.ts",
      dependencies: ["chromium"],
    },
  ],
  // Dos servidores del MISMO build: el de las pruebas y, en el 3101, uno sin
  // BOT_PASSWORD, para comprobar que sin la variable /bot no existe
  // (e2e/bot.spec.ts). Playwright levanta las entradas de `webServer` en orden,
  // esperando a que cada una responda (runner/index.js: un `await` por tarea),
  // así que el segundo arranca cuando el primero ya compiló.
  webServer: [
    {
      command: `npm run build && npm run start -- -p ${PORT}`,
      url: BASE_URL,
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
      env: {
        SITE_URL: BASE_URL,
        NEXT_PUBLIC_WHATSAPP_NUMBER: "50200000000",
        // Contraseña del cotizador privado, solo de este servidor de pruebas:
        // sin ella la ruta responde 404 y e2e/cotizador.spec.ts no tiene qué probar.
        COTIZADOR_PASSWORD: "contrasena-de-prueba-e2e",
        // El chat va tras esta bandera, que se lee al compilar: sin ella el
        // build no trae el lanzador y e2e/chat.spec.ts no tiene qué probar.
        NEXT_PUBLIC_CHAT_ENABLED: "true",
        // Next carga `.env.local` del desarrollador, pero no pisa una variable ya
        // definida, ni siquiera vacía. Sin esto, correr los e2e en local reenviaba
        // cada evento del chat y cada cotización de prueba al Apps Script REAL
        // (la hoja de producción) y mandaba visitas a Google Analytics. Vacías:
        // `decideQuoteLogForward` / `decideChatLogForward` no reenvían y el
        // componente de Analytics no se monta.
        QUOTE_LOG_URL: "",
        QUOTE_LOG_TOKEN: "",
        NEXT_PUBLIC_GA_MEASUREMENT_ID: "",
        // Contraseña de /bot, solo de este servidor de pruebas (e2e/bot.spec.ts).
        BOT_PASSWORD: "contrasena-del-bot-e2e",
        ...SIN_SERVICIOS_DEL_BOT,
      },
    },
    {
      command: `npm run start -- -p ${PORT_SIN_BOT}`,
      url: `http://localhost:${PORT_SIN_BOT}`,
      timeout: 120_000,
      // Nunca uno que ya estuviera corriendo: un proceso suelto en el 3101 (de
      // otro build, o con BOT_PASSWORD) haría pasar o fallar la prueba del 404
      // por razones ajenas. Si el puerto está ocupado, Playwright falla y avisa.
      reuseExistingServer: false,
      env: {
        SITE_URL: `http://localhost:${PORT_SIN_BOT}`,
        NEXT_PUBLIC_WHATSAPP_NUMBER: "50200000000",
        COTIZADOR_PASSWORD: "contrasena-de-prueba-e2e",
        QUOTE_LOG_URL: "",
        QUOTE_LOG_TOKEN: "",
        NEXT_PUBLIC_GA_MEASUREMENT_ID: "",
        // Vacía, no ausente: así tampoco la llena un `.env.local` con la real.
        BOT_PASSWORD: "",
        ...SIN_SERVICIOS_DEL_BOT,
      },
    },
  ],
});
