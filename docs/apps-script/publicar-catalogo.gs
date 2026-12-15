/**
 * SONORO — Botón «Publicar catálogo»
 *
 * Agrega el menú «Sonoro → Publicar catálogo» al libro SONORO_CATALOGO. Al
 * pulsarlo:
 *   1. Revisa el libro contra el catálogo publicado (revision-catalogo.gs).
 *   2. Si algo parece un error, lo muestra y espera: «Revisar» no publica,
 *      «Publicar igual» sí.
 *   3. Si todo se ve bien, pide confirmación y lanza el proceso
 *      .github/workflows/publicar-catalogo.yml.
 *
 * Este archivo NO se ejecuta desde el repositorio: es la copia versionada de lo
 * que está pegado en el editor de Apps Script del libro. Si se edita allá, hay
 * que traer el cambio acá, y al revés.
 *
 * INSTALACIÓN (detalle en docs/publicar-catalogo.md)
 *   1. En SONORO_CATALOGO: Extensiones → Apps Script. Pega este archivo y crea
 *      un segundo archivo, revision-catalogo.gs, con su contenido.
 *   2. Configuración del proyecto → Propiedades del script → agregar
 *      GITHUB_TOKEN con el token fine-grained (solo Actions: read & write).
 *   3. Recarga el libro: aparece el menú «Sonoro». La primera vez pide permisos.
 */

var REPO = "B4rr13nt0s/sonoro";
var CATALOGO_PUBLICADO =
  "https://raw.githubusercontent.com/B4rr13nt0s/sonoro/main/data/catalog.json";

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Sonoro")
    .addItem("Publicar catálogo", "publicarCatalogo")
    .addToUi();
}

function publicarCatalogo() {
  var ui = SpreadsheetApp.getUi();

  var publicado = UrlFetchApp.fetch(CATALOGO_PUBLICADO, { muteHttpExceptions: true });
  if (publicado.getResponseCode() !== 200) {
    var sinRevision = ui.alert(
      "No se pudo leer el catálogo publicado. ¿Publicar sin revisión?",
      ui.ButtonSet.YES_NO,
    );
    if (sinRevision === ui.Button.YES) mostrarResultado_(lanzarProceso_("publicar-catalogo.yml"));
    return;
  }

  var hallazgos = [];
  var filas = [];
  SpreadsheetApp.getActive()
    .getSheets()
    .forEach(function (hoja) {
      var nombre = hoja.getName();
      if (HOJAS_IGNORADAS.indexOf(nombre) !== -1) return;
      var leido = filasDeHoja(nombre, hoja.getDataRange().getValues());
      filas = filas.concat(leido.filas);
      leido.faltantes.forEach(function (columna) {
        hallazgos.push({
          sku: "",
          nombre: nombre,
          motivo: "la hoja " + nombre + " no tiene la columna " + columna,
        });
      });
    });
  hallazgos = hallazgos.concat(revisarCatalogo(filas, JSON.parse(publicado.getContentText())));

  if (hallazgos.length === 0) {
    var respuesta = ui.alert("¿Publicar el catálogo en el sitio?", ui.ButtonSet.YES_NO);
    if (respuesta === ui.Button.YES) mostrarResultado_(lanzarProceso_("publicar-catalogo.yml"));
    return;
  }
  ui.showModalDialog(dialogoHallazgos_(hallazgos), "Revisa estos datos antes de publicar");
}

// Lo llama el botón «Publicar igual» del diálogo, que muestra el resultado en
// su propio cuerpo: abrir otro diálogo desde acá reemplazaría este.
function publicarIgual() {
  return lanzarProceso_("publicar-catalogo.yml");
}

function escapar_(texto) {
  return String(texto)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function dialogoHallazgos_(hallazgos) {
  var filas = hallazgos
    .map(function (h) {
      return (
        "<tr><td>" +
        escapar_(h.nombre) +
        "</td><td><code>" +
        escapar_(h.sku) +
        "</code></td><td>" +
        escapar_(h.motivo) +
        "</td></tr>"
      );
    })
    .join("");
  var html =
    "<style>" +
    "body{font-family:Arial,sans-serif;font-size:13px;color:#0B0B0C}" +
    "table{border-collapse:collapse;width:100%}" +
    "td,th{border-bottom:1px solid #ECECEA;padding:6px;text-align:left;vertical-align:top}" +
    "button{border-radius:999px;padding:8px 16px;font-size:13px;cursor:pointer}" +
    ".acciones{margin-top:16px;display:flex;gap:8px;justify-content:flex-end}" +
    "</style>" +
    "<p>Estos datos parecen raros. No se publicó nada todavía.</p>" +
    "<table><tr><th>Producto</th><th>Código</th><th>Motivo</th></tr>" +
    filas +
    "</table>" +
    '<div class="acciones" id="acciones">' +
    '<button onclick="google.script.host.close()">Revisar</button>' +
    '<button id="publicar" style="background:#0B0B0C;color:#fff;border:0" ' +
    "onclick=\"this.disabled=true;this.textContent='Publicando…';" +
    'google.script.run.withSuccessHandler(mostrar).withFailureHandler(fallo).publicarIgual()">' +
    "Publicar igual</button></div>" +
    '<p id="resultado"></p>' +
    "<script>" +
    "function mostrar(r){" +
    "document.getElementById('acciones').style.display='none';" +
    "var p=document.getElementById('resultado');p.textContent=r.mensaje;" +
    "if(r.enlace){var a=document.createElement('a');a.href=r.enlace;a.target='_blank';" +
    "a.textContent=' Ver el proceso en GitHub';p.appendChild(a);}}" +
    "function fallo(e){mostrar({mensaje:'No se pudo lanzar la publicación: '+e.message});}" +
    "</script>";
  return HtmlService.createHtmlOutput(html).setWidth(640).setHeight(440);
}

// Igual en los dos libros: cada uno es un proyecto de Apps Script aparte.
// Devuelve { ok, mensaje, enlace } sin mostrar nada: quien llama decide dónde
// se ve (un aviso del libro o el diálogo de la revisión).
function lanzarProceso_(archivo) {
  var token = PropertiesService.getScriptProperties().getProperty("GITHUB_TOKEN");
  if (!token) {
    return { ok: false, mensaje: "Falta configurar GITHUB_TOKEN en las propiedades del script." };
  }
  var respuesta = UrlFetchApp.fetch(
    "https://api.github.com/repos/" + REPO + "/actions/workflows/" + archivo + "/dispatches",
    {
      method: "post",
      contentType: "application/json",
      payload: JSON.stringify({ ref: "main" }),
      headers: {
        Authorization: "Bearer " + token,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      muteHttpExceptions: true,
    },
  );
  var codigo = respuesta.getResponseCode();
  if (codigo === 204) {
    return {
      ok: true,
      mensaje: "Publicación iniciada. En unos minutos está en el sitio; si falla te llega un correo.",
      enlace: "https://github.com/" + REPO + "/actions/workflows/" + archivo,
    };
  }
  if (codigo === 401 || codigo === 403) {
    return {
      ok: false,
      mensaje:
        "El token de GitHub venció o no tiene permiso: créalo de nuevo (docs/publicar-catalogo.md).",
    };
  }
  return { ok: false, mensaje: "GitHub respondió " + codigo + ": " + respuesta.getContentText() };
}

function mostrarResultado_(resultado) {
  var ui = SpreadsheetApp.getUi();
  if (!resultado.ok) {
    ui.alert(resultado.mensaje);
    return;
  }
  var html = HtmlService.createHtmlOutput(
    '<p style="font-family:Arial,sans-serif;font-size:14px">' +
      resultado.mensaje +
      '</p><p style="font-family:Arial,sans-serif;font-size:13px"><a href="' +
      resultado.enlace +
      '" target="_blank">Ver el proceso en GitHub</a></p>',
  )
    .setWidth(420)
    .setHeight(130);
  ui.showModalDialog(html, "Sonoro");
}
