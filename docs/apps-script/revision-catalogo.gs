/**
 * SONORO — Revisión previa del catálogo
 *
 * Las reglas que el botón «Sonoro → Publicar catálogo» corre ANTES de publicar:
 * compara el libro con el catálogo publicado y devuelve los datos que parecen
 * un error de dedo (diseño: docs/superpowers/specs/2026-12-15-publicar-catalogo-design.md).
 *
 * Este archivo NO se ejecuta desde el repositorio: es la copia versionada de lo
 * que está pegado en el editor de Apps Script de SONORO_CATALOGO, como un
 * segundo archivo junto a publicar-catalogo.gs. Si se edita allá, hay que traer
 * el cambio acá, y al revés. Instalación: docs/publicar-catalogo.md.
 *
 * Es JavaScript plano, sin módulos: scripts/publicar/revision-catalogo.test.ts
 * lo prueba en Node. Por eso las constantes van con `var` y las funciones con
 * `function`, que son lo que queda a la vista de la prueba.
 */

// Umbrales de la revisión. Al cambiarlos, hay que volver a pegar este archivo.
var UMBRALES = {
  // Un precio que sube o baja MÁS de esta fracción respecto del publicado.
  cambioPrecio: 0.5,
  // Un precio menor que esto, en centavos (Q 10.00).
  precioMinimoCents: 1000,
  // MÁS de estos productos que pasan a agotado o inactivo en una publicación.
  bajasMaximas: 10,
};

// Hojas del libro que no son de producto (scripts/catalogo/hojas.ts).
var HOJAS_IGNORADAS = ["INSTRUCCIONES", "LISTAS"];

var COLUMNAS_REVISADAS = ["sku", "nombre", "precio", "precio_antes", "disponibilidad", "activo"];

// La misma salida que formatQ (lib/format/precio.ts): «Q 2,450.00», con
// espacio duro. Sin Intl, que Apps Script no garantiza.
function formatoQ(cents) {
  var signo = cents < 0 ? "-" : "";
  var partes = (Math.abs(cents) / 100).toFixed(2).split(".");
  var miles = partes[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return "Q " + signo + miles + "." + partes[1];
}

function booleanoDeCelda(valor) {
  if (valor === true || valor === false) return valor;
  var texto = String(valor).trim().toUpperCase();
  if (texto === "VERDADERO" || texto === "TRUE") return true;
  if (texto === "FALSO" || texto === "FALSE") return false;
  return valor;
}

// `valores`: getValues() de la hoja; la fila 0 son los encabezados.
function filasDeHoja(hoja, valores) {
  var encabezados = (valores[0] || []).map(function (e) {
    return String(e).trim().toLowerCase();
  });
  var indice = {};
  var faltantes = [];
  COLUMNAS_REVISADAS.forEach(function (columna) {
    var i = encabezados.indexOf(columna);
    if (i === -1) faltantes.push(columna);
    indice[columna] = i;
  });
  var celda = function (fila, columna) {
    return indice[columna] === -1 ? "" : fila[indice[columna]];
  };
  var filas = [];
  for (var n = 1; n < valores.length; n++) {
    var fila = valores[n];
    var sku = String(celda(fila, "sku")).trim();
    if (!sku) continue;
    filas.push({
      hoja: hoja,
      sku: sku,
      nombre: String(celda(fila, "nombre")).trim(),
      precio: celda(fila, "precio"),
      precioAntes: celda(fila, "precio_antes"),
      disponibilidad: String(celda(fila, "disponibilidad")).trim(),
      activo: booleanoDeCelda(celda(fila, "activo")),
    });
  }
  return { filas: filas, faltantes: faltantes };
}

function esNumero(valor) {
  return typeof valor === "number" && isFinite(valor);
}

// `publicados`: data/catalog.json de main (sku, nombre, precioCents,
// disponibilidad, activo). Devuelve [{ sku, nombre, motivo }].
function revisarCatalogo(filas, publicados) {
  var porSku = {};
  publicados.forEach(function (p) {
    porSku[p.sku] = p;
  });
  var hallazgos = [];
  var bajas = [];

  filas.forEach(function (f) {
    var publicado = Object.prototype.hasOwnProperty.call(porSku, f.sku) ? porSku[f.sku] : null;
    var agrega = function (motivo) {
      hallazgos.push({ sku: f.sku, nombre: f.nombre, motivo: motivo });
    };

    // Regla 4: lo que estaba a la venta y queda agotado o inactivo.
    if (
      publicado &&
      publicado.activo &&
      publicado.disponibilidad !== "agotado" &&
      (f.activo === false || f.disponibilidad === "agotado")
    ) {
      bajas.push(f);
    }

    // Reglas 1–3: solo para lo que sigue a la venta.
    if (f.activo === false) return;
    if (!esNumero(f.precio)) {
      agrega("el precio no es un número");
      return;
    }
    var cents = Math.round(f.precio * 100);

    // Regla 1: cambio grande respecto del publicado.
    if (publicado && publicado.precioCents > 0) {
      var cambio = (cents - publicado.precioCents) / publicado.precioCents;
      if (Math.abs(cambio) > UMBRALES.cambioPrecio) {
        var porcentaje = Math.round(Math.abs(cambio) * 100);
        agrega(
          formatoQ(publicado.precioCents) +
            " → " +
            formatoQ(cents) +
            " (" +
            (cambio < 0 ? "−" : "+") +
            porcentaje +
            " %)",
        );
      }
    }

    // Regla 2: precio demasiado bajo.
    if (cents < UMBRALES.precioMinimoCents) {
      agrega(
        "precio menor que " + formatoQ(UMBRALES.precioMinimoCents) + " (" + formatoQ(cents) + ")",
      );
    }

    // Regla 3: el precio tachado tiene que ser mayor que el precio.
    if (esNumero(f.precioAntes)) {
      var antesCents = Math.round(f.precioAntes * 100);
      if (antesCents <= cents) {
        agrega(
          "precio anterior (" +
            formatoQ(antesCents) +
            ") no es mayor que el precio (" +
            formatoQ(cents) +
            ")",
        );
      }
    }
  });

  if (bajas.length > UMBRALES.bajasMaximas) {
    bajas.forEach(function (f) {
      hallazgos.push({
        sku: f.sku,
        nombre: f.nombre,
        motivo: "pasa a agotado o inactivo (" + bajas.length + " en total)",
      });
    });
  }
  return hallazgos;
}
