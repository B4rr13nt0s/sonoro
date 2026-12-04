# Foto del producto en la vista previa del enlace (diseño)

Aprobado por Byron el 4 de diciembre de 2026.

## Para qué

Al pegar el enlace de una ficha en WhatsApp —el canal principal de venta— la
tarjeta muestra la foto de ese producto, además de los datos que ya mostraba.

## Qué se ve

Imagen de 1200 × 630:

- **Izquierda, fondo blanco:** la primera foto de la ficha, entera y sin
  recortar.
- **Derecha, fondo negro:** marca, nombre, precio y logo.

Un producto sin foto conserva la tarjeta de hoy. Uno retirado o inactivo no
lleva precio, como hoy; si tiene foto, la muestra.

## Restricciones

- Las fotos son WebP: se convierten antes de dibujarlas.
- La imagen que se sirve pesa poco (menos de 300 KB) para que WhatsApp la
  muestre en grande: se entrega en JPG.
- Se sigue pregenerando al compilar (`generateStaticParams`).
- Una foto que no se puede leer no tumba el build: esa ficha sale con la
  tarjeta sin foto, y queda un aviso en el log.
- Sin degradados, sin sombras, sin copy nuevo. Precio con `formatQ`.

## Enfoques

1. **Foto con datos** (elegido): conserva el precio y el nombre dentro de la
   imagen.
2. Solo la foto: más limpia, pero el precio deja de verse en la imagen.

La foto se lee de su URL en Vercel Blob (la del catálogo) y no de
`assets/productos/`: leer del disco obligaría a meter las fotos en el paquete de
la función que revalida, que es justo lo que Blob evita.

## Fuera de alcance

Las demás páginas (portada, categorías, marcas) y la ficha misma.
