import test from "node:test";
import assert from "node:assert/strict";

import type { CartItem } from "../cart/types.ts";
import { INSTALACION, INSTALACION_PROCESO } from "../politicas.ts";
import {
  buildAvailabilityInquiryMessage,
  buildChatHandoffMessage,
  buildOrderMessage,
  buildProductInquiryMessage,
  buildVehicleInquiryMessage,
} from "../whatsapp/message.ts";
import { FRASE_ESPERA, FRASE_TRASPASO, esPedidoDelCarrito, horarioLegible } from "./textos.ts";

const item: CartItem = {
  sku: "SQ12-D2",
  qty: 1,
  unitPriceCents: 245000,
  currency: "GTQ",
  nombreSnapshot: 'Serie SQ 12" D2',
  imagenSnapshot: null,
  addedAt: "2026-12-01T10:00:00.000Z",
};

test("horarioLegible", () => {
  assert.equal(
    horarioLegible("Mo-Fr 09:00-18:00,Sa 09:00-13:00"),
    "Lunes a viernes de 9:00 a 18:00; sábado de 9:00 a 13:00",
  );
  assert.equal(horarioLegible(""), null);
  assert.equal(horarioLegible(undefined), null);
  assert.equal(horarioLegible("cualquier cosa"), null);
  assert.equal(horarioLegible("Mo-Fr 09:00-18:00,basura"), null);
});

test("reconoce el pedido del carrito con el mensaje REAL", () => {
  const texto = buildOrderMessage({ items: [item], ref: "SNR-A7K2M" });
  assert.deepEqual(esPedidoDelCarrito(texto), { ref: "SNR-A7K2M" });
  assert.deepEqual(esPedidoDelCarrito(`  \n${texto}\n `), { ref: "SNR-A7K2M" });
});

test("pedido sin línea Ref: ref es null", () => {
  assert.deepEqual(esPedidoDelCarrito("Hola Sonoro, quiero pedir:\n\n1x algo"), { ref: null });
});

test("los otros mensajes del sitio NO son pedido", () => {
  for (const t of [
    buildChatHandoffMessage({ consulta: "sub 12", tema: null }),
    buildProductInquiryMessage({ nombre: "Sub", sku: "SQ12-D2", url: "https://x.test/p" }),
    buildAvailabilityInquiryMessage("sub 12"),
    buildVehicleInquiryMessage(),
    "hola, quiero pedir un sub",
  ])
    assert.equal(esPedidoDelCarrito(t), null);
});

test("la frase de traspaso no cambia", () => {
  assert.equal(
    FRASE_TRASPASO,
    "Lo traslado con mi superior para que continúe con usted por aquí. Le contestará en cuanto pueda.",
  );
});

test("la frase de espera no anuncia un traslado", () => {
  assert.equal(FRASE_ESPERA, "Permítame un momento, por favor.");
});

test("INSTALACION_PROCESO: la frase de Byron y la misma condición que INSTALACION", () => {
  assert.ok(
    INSTALACION_PROCESO.startsWith(
      "En la compra de nuestros productos se incluye una instalación básica. En caso de que",
    ),
  );
  assert.ok(INSTALACION_PROCESO.includes(INSTALACION.replace("Incluye instalación básica. ", "")));
  assert.ok(
    INSTALACION_PROCESO.endsWith("Sonoro solamente instala productos vendidos por Sonoro."),
  );
});
