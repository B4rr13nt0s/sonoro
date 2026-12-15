/**
 * SONORO — Botón «Publicar vehículos»
 *
 * Agrega el menú «Sonoro → Publicar vehículos» al libro SONORO_VEHICULOS. Al
 * pulsarlo lanza el proceso .github/workflows/publicar-vehiculos.yml, que baja
 * este libro, lo importa, corre las pruebas y lo publica.
 *
 * Este archivo NO se ejecuta desde el repositorio: es la copia versionada de lo
 * que está pegado en el editor de Apps Script del libro. Si se edita allá, hay
 * que traer el cambio acá, y al revés.
 *
 * INSTALACIÓN (detalle en docs/publicar-catalogo.md)
 *   1. En SONORO_VEHICULOS: Extensiones → Apps Script. Borra el contenido y pega
 *      este archivo.
 *   2. Configuración del proyecto → Propiedades del script → agregar
 *      GITHUB_TOKEN con el token fine-grained (solo Actions: read & write).
 *   3. Recarga el libro: aparece el menú «Sonoro». La primera vez pide permisos.
 */

var REPO = "B4rr13nt0s/sonoro";

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu("Sonoro")
    .addItem("Publicar vehículos", "publicarVehiculos")
    .addToUi();
}

function publicarVehiculos() {
  var ui = SpreadsheetApp.getUi();
  var respuesta = ui.alert("¿Publicar los vehículos en el sitio?", ui.ButtonSet.YES_NO);
  if (respuesta === ui.Button.YES) mostrarResultado_(lanzarProceso_("publicar-vehiculos.yml"));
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
