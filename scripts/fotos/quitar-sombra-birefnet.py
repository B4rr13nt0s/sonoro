"""Quita la sombra de fotos de producto sobre blanco con BiRefNet.

uso: python -I scripts/fotos/quitar-sombra-birefnet.py <entrada> <salida> <modelo.onnx> [regex-de-nombres]

Para los productos claros (aluminio plateado, blanco) donde IS-Net
(quitar-sombra.py) borra pedazos del producto porque se confunden con el
fondo: es el caso de los subwoofers marinos MM1024 y MM1224. BiRefNet separa
mucho mejor los bordes finos y las piezas plateadas.

el modelo es BiRefNet-general-epoch_244.onnx de rembg (github.com/danielgatis/rembg,
release v0.0.0, ~927 MB). NO se versiona: bajarlo a una carpeta fuera del repo.
la salida son PNG sin sombra; después se pasan por normalizar-producto.mjs.

- Los pixeles del producto son EXACTAMENTE los del original: el modelo solo
  decide el alfa, y el resultado es original * alfa + blanco * (1 - alfa).
- Un hueco del alfa rodeado de producto (el modelo suele dejar uno dentro de
  una ventana o un cono claro) se rellena con el original, junto con unos
  pixeles de su orilla, donde el alfa quedaba a medias.
- Sin GPU tarda ~30 s por foto.
"""
import os, re, sys
import numpy as np
import onnxruntime as ort
from PIL import Image
from scipy import ndimage

ENTRADA, SALIDA, MODELO = sys.argv[1:4]
FILTRO = re.compile(sys.argv[4]) if len(sys.argv) > 4 else None
OMITIR = re.compile(r"_(agua|conectores|instalad[ao]\d*|localizaciones)\.")
LADO = 1024  # lado cuadrado con el que se entrenó el modelo
ORILLA_HUECO = 6  # px alrededor de un hueco rellenado que también se fuerzan a producto
MEDIA = np.array([0.485, 0.456, 0.406], np.float32)
STD = np.array([0.229, 0.224, 0.225], np.float32)

os.makedirs(SALIDA, exist_ok=True)
sesion = ort.InferenceSession(MODELO, providers=["CPUExecutionProvider"])
nombre_entrada = sesion.get_inputs()[0].name

for f in sorted(os.listdir(ENTRADA)):
    if not re.search(r"\.(png|jpe?g|webp)$", f, re.I):
        continue
    if OMITIR.search(f) or (FILTRO and not FILTRO.search(f)):
        continue
    im = Image.open(os.path.join(ENTRADA, f)).convert("RGB")
    x = np.asarray(im.resize((LADO, LADO), Image.BICUBIC), np.float32) / 255.0
    x = ((x - MEDIA) / STD).transpose(2, 0, 1)[None].astype(np.float32)
    logits = sesion.run(None, {nombre_entrada: x})[-1][0, 0]
    alfa = 1.0 / (1.0 + np.exp(-logits))
    alfa = np.asarray(
        Image.fromarray((alfa * 255).astype(np.uint8)).resize(im.size, Image.BICUBIC), np.float32
    ) / 255.0

    solido = alfa > 0.5
    relleno = ndimage.binary_fill_holes(solido)
    huecos = relleno & ~solido
    orilla = ndimage.binary_dilation(huecos, iterations=ORILLA_HUECO) & relleno
    alfa = np.where(orilla, 1.0, alfa)[..., None]

    salida = np.asarray(im, np.float32) * alfa + 255.0 * (1 - alfa)
    Image.fromarray(np.clip(salida + 0.5, 0, 255).astype(np.uint8)).save(
        os.path.join(SALIDA, os.path.splitext(f)[0] + ".png"), compress_level=1
    )
    print(f, "huecos rellenados:", int(huecos.sum()), "px")
