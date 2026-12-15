/**
 * Un orden al azar de los índices 0…n-1 (Fisher-Yates). Devuelve los índices y
 * no la lista barajada para poder barajar nodos de React sin copiarlos.
 *
 * `azar` es inyectable para probarla; en el sitio es `Math.random`, que solo se
 * llama desde el navegador, después de hidratar: en el servidor el orden es el
 * de relevancia, y barajar ahí daría un HTML distinto al del cliente.
 */
export function barajar(n: number, azar: () => number = Math.random): number[] {
  const orden = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i -= 1) {
    const j = Math.floor(azar() * (i + 1));
    [orden[i], orden[j]] = [orden[j]!, orden[i]!];
  }
  return orden;
}
