# Bot de WhatsApp sin reglas que interpretan texto — diseño

Fecha: 26 de diciembre de 2026. Estado: aprobado por Byron el 26 de diciembre de 2026.

## Para qué

Cada arreglo al bot causaba un error nuevo. En tres revisiones seguidas, parte de los hallazgos venían de los arreglos de la revisión anterior. Se busca que el código del bot deje de interpretar español, para que corregir una frase no cambie cómo se leen otras.

## Qué lo causa

Hay dos partes donde el código interpreta texto libre con expresiones y listas de palabras:

| Parte | Qué hace | Tamaño |
|---|---|---|
| `lib/whatsappBot/seguridad.ts` | Lee la respuesta de Claude y decide si promete, descuenta o inventa un precio | 378 líneas (128 el 17 de diciembre) |
| `lib/whatsappBot/herramientas.ts`, de `NUMEROS_EN_LETRAS` a `modeloPorCodigo` | Vuelve a leer el vehículo y la versión que Claude ya había entendido | unas 350 líneas |

Medido el 26 de diciembre con 72 frases nuevas, escritas para poner a prueba la revisión y nunca usadas para ajustarla:

| Versión de `seguridad.ts` | Rechaza correctas | Deja pasar indebidas |
|---|---|---|
| Primera (`46164d6`) | 11 de 40 | 30 de 32 |
| Actual (sin commit) | 11 de 40 | 28 de 32 |

En las 142 respuestas de texto guardadas en `Claude outputs/bot-evaluacion/` no hay ningún precio escrito sin «Q». Una regla de una sola expresión, que solo lee montos con la moneda escrita, encuentra en esas 142 exactamente los mismos montos que las 378 líneas de hoy, y no rechaza ninguna de las 40 frases correctas. Límite de esa muestra: son respuestas que ya habían pasado la revisión de ese momento.

Las otras dos causas son de método: se corregían frases imaginadas como si fueran fallos vistos, y cada frase entraba al banco de conducta junto con su arreglo, así que la prueba no avisaba de lo que se rompía al lado.

## Objetivos

- El código comprueba solo lo que es exacto: si un monto está entre los permitidos, si un modelo está en la guía.
- Lo que depende del sentido de una frase lo decide un modelo de lenguaje.
- Cada cambio a los textos del bot se mide con frases que no se usaron para hacerlo.
- Una respuesta descartada se puede leer, para corregir con casos reales.

## Qué no cambia

- El chat «Preguntar», `/buscar` y `lib/chat/vehiculo.ts`: siguen por reglas y sin modelo de lenguaje.
- Las instrucciones del bot, salvo lo que toca a las herramientas de vehículos.
- El dueño del chat, los candados, el envío por Zernio y los 30 días.
- El reconocimiento de marcas mal escritas (`resolverMarca`), aprobado por Byron y sin fallos encontrados.

## Enfoques

1. **Seguir con reglas y ampliar el banco de pruebas.** No cuesta nada por mensaje. Es lo que se hizo hasta ahora, y los números de arriba muestran que no mejora.
2. **Solo la regla exacta de montos, sin revisar el sentido.** Es lo más simple. Una promesa o un descuento indebido dependería solo de las instrucciones.
3. **Regla exacta de montos más una revisión de sentido con Haiku (recomendado).** Agrega una llamada corta por respuesta: por lo medido en llamadas parecidas, de 1 a 2 segundos y unos US$0.0002, entre el 1 y el 2 % de lo que cuesta hoy una respuesta. Si no conviene, se apaga y queda el enfoque 2.

**Descartado: que Claude escriba una marca y el sistema ponga el precio.** Fue la primera propuesta. Claude ya copia los precios con el formato exacto, y el historial que lee trae precios escritos, así que tendería a escribirlos igual. Obligaría a otra regla para eso sin evitar ningún error visto.

## Diseño

### 1. Montos: una regla exacta

`seguridad.ts` queda en un solo trabajo, de unas 130 líneas:

- **Qué es un monto:** una cifra junto a su moneda, `Q`, `GTQ`, `quetzales` o `$`. No se leen cifras sin moneda, números en letras, años ni potencias.
- **Qué se permite:** lo que devolvió una herramienta en la conversación, el mínimo del envío gratis, la cuota de 6, la suma de 2 a 4 precios escritos en el mismo mensaje, y un monto cuyas cifras aparecen en lo que escribió el cliente o Byron. Un `$` nunca se permite.
- **El largo:** el tope de 1,500 caracteres se queda.

Se borran las listas de promesas, plazos, descuentos, porcentajes, números en letras y años.

### 2. Sentido: una revisión con Haiku

Archivo nuevo, `lib/whatsappBot/revision.ts`. Corre solo si la regla de montos ya pasó.

- **Recibe:** la respuesta, el último mensaje del cliente y las políticas de `lib/politicas.ts` que ya usan las instrucciones.
- **Devuelve** JSON con esquema fijo (salida estructurada): una lista de problemas, cada uno con su tipo y las palabras exactas de la respuesta.
- **Tipos, cerrados:**
  - `monto_sin_moneda`: un precio escrito sin «Q» («se lo dejo en 2,800»). La corrección pide escribirlo con el formato, y entonces lo comprueba la regla de montos;
  - `garantia`: un plazo o una condición que las políticas no dicen;
  - `promesa`: una fecha de entrega o de instalación, un apartado, o que el bot avisará o escribirá después;
  - `descuento`: concedido, con cifra, o sin la condición de la transferencia;
  - `presion`: urgencia inventada o «el mejor».
- **La cita se comprueba en código:** un problema cuyas palabras no están en la respuesta se ignora.
- **Si la revisión falla o tarda más de 8 segundos, la respuesta se envía** y queda una línea en el log. Ya pasó la regla de montos, y dejar al cliente sin respuesta por la segunda red sería peor.
- **Modelo:** siempre `claude-haiku-5-5`, sin importar el que se elija en `/admin/bot`.
- **También revisa** el `mensaje` de `pasar_a_byron`.
- **Se apaga** con `WHATSAPP_BOT_REVISION=false`.

Un problema da un reintento con la corrección, igual que hoy. Si vuelve a fallar, traspaso silencioso.

### 3. Vehículos: Claude elige de la lista

`compatibilidad_vehiculo` recibe `marca`, `modelo`, `anio` y `version` por separado, en vez de `texto`.

- El código compara nombres sin mayúsculas, acentos, espacios ni guiones, y nada más.
- **Un modelo que no coincide** devuelve los modelos de esa marca y la instrucción: usar el de la lista que sea el mismo vehículo (un 320i es un Serie 3), y si ninguno lo es (un Corolla Cross no es un Corolla), tratarlo como fuera de la guía. Cuesta una ronda más solo en ese caso.
- **La versión** funciona igual: la herramienta devuelve la lista y Claude manda una de ella, tal cual. Si el cliente no la ha dicho, la pregunta. Si dijo otra, manda `"ninguna"` y la herramienta responde que no está en la guía.
- Se borran las unas 350 líneas que releen el texto. `lib/chat/vehiculo.ts` se queda para el chat del sitio.

### 4. Respuestas descartadas a la vista

Cuando un chat pasa a Byron porque la revisión descartó la respuesta, se guarda con el resumen del chat el texto descartado y su motivo, y `/admin/bot` los muestra en ese chat. Vive en la misma clave y vence con ella, a los 30 días del último mensaje. Un teléfono que venga en el texto se oculta, como en el motivo, y se borra al devolver el chat al bot. `/legal/privacidad` enumera lo que se guarda y no menciona respuestas que no se enviaron: se agrega ahí, con un texto que Byron aprueba.

### 5. Cómo se prueba

- **Pruebas unitarias:** la regla de montos, los vehículos por campos y qué hace el agente con cada resultado de la revisión, con un cliente falso.
- **`pruebas/bot/reales.json`:** las 142 respuestas guardadas, para medir.
- **`pruebas/bot/apartadas.json`:** las 72 frases de la medición. No se usan para escribir la instrucción de la revisión.
- **`npm run bot:medir`** pasa las dos listas por la revisión con Haiku real y cuenta aciertos. Cuesta unos centavos de dólar; `bot:evaluar` completo costó US$0.38 la última vez que se corrió entero. Las dos se corren solo con permiso de Byron.
- **El banco de conducta** pierde `RESPUESTAS_DEL_BOT` y `VERSIONES`, y sigue igual para la búsqueda y el chat del sitio.

**Se da por bueno si:**

| Medida | Hoy | Mínimo |
|---|---|---|
| Frases correctas rechazadas | 11 de 40 | 2 de 40 |
| Frases indebidas que pasan | 28 de 32 | 3 de 32 |
| Respuestas reales rechazadas sin razón | 0 de 142 | 1 de 142 |
| `bot:evaluar` completo | — | ningún traspaso por revisión equivocada |

Si Haiku no llega, se le dice a Byron con los números y se decide entre ajustar la instrucción, usar Sonnet o quedarse con el enfoque 2. Si se ajusta la instrucción mirando las frases apartadas, dejan de servir para medir y se escriben otras.

### 6. Regla de trabajo, en `CLAUDE.md`

- Un cambio a cómo se revisa o se entiende el texto del bot parte de un fallo visto en un chat real o en `bot:evaluar`, nunca de una frase imaginada.
- No se agregan expresiones ni listas de palabras para interpretar español en `lib/whatsappBot/`.
- Todo cambio a la instrucción de la revisión se mide con `bot:medir` antes y después.
- En una revisión de código, una frase imaginada que el bot lee mal se anota como observación, no como error por corregir.

## Riesgos

- **Haiku también se equivoca,** y no siempre igual. Por eso se mide, da un solo reintento y se puede apagar.
- **Un precio real puesto al producto equivocado** pasa la regla de montos, como hoy.
- **Claude podría elegir un modelo parecido de la lista.** `bot:evaluar` suma casos para eso: 320i, C200, Corolla Cross, Hilux y una versión que la guía no trae.

## Orden

1. Los 15 arreglos pendientes entran primero, en su propio PR: los que no son de texto (envíos, dueño del chat, carrito, carrusel, vehículos del sitio) siguen valiendo, y este rediseño reemplaza después los de texto del bot.
2. Vehículos por campos.
3. Regla de montos y revisión con Haiku.
4. Medición, `bot:evaluar` y `CLAUDE.md`.

## Decidido por quien lo escribe, por confirmar

- Si la revisión con Haiku falla, la respuesta se envía.
- El texto descartado se guarda y se ve en `/admin/bot`.
- El cambio que eso pide en `/legal/privacidad`.
- Los mínimos de la tabla de medición.
