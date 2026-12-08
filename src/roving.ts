// Roving tabindex: un grupo de elementos enfocables ocupa UNA sola parada de
// tabulación (el elemento con tabindex="0"); dentro, el foco se mueve con las
// flechas. Sin esto, cruzar el mapa o el ranking con Tab son 236 pulsaciones.

/** Mueve la parada de tabulación del grupo a `item`. */
export function setStop(group: Element, item: Element | undefined | null): void {
  if (!item) return;
  for (const el of group.querySelectorAll('[tabindex="0"]')) el.setAttribute('tabindex', '-1');
  item.setAttribute('tabindex', '0');
}

/**
 * Navegación con flechas entre los hijos directos de una lista (prevKey/nextKey,
 * Inicio y Fin). Los hijos nacen con tabindex="-1" y la parada inicial se fija
 * con setStop tras cada render. Idempotente: los listeners van en el contenedor.
 */
export function enableRovingList(list: HTMLElement, prevKey: string, nextKey: string): void {
  if (list.dataset.roving) return;
  list.dataset.roving = '1';
  const item = (e: Event): HTMLElement | null => {
    const t = e.target as HTMLElement;
    return t.parentElement === list ? t : null;
  };
  list.addEventListener('focusin', (e) => setStop(list, item(e)));
  list.addEventListener('keydown', (e) => {
    const cur = item(e);
    if (!cur) return;
    let to: Element | null;
    if (e.key === prevKey) to = cur.previousElementSibling;
    else if (e.key === nextKey) to = cur.nextElementSibling;
    else if (e.key === 'Home') to = list.firstElementChild;
    else if (e.key === 'End') to = list.lastElementChild;
    else return;
    e.preventDefault(); // las flechas no deben desplazar además la lista
    (to as HTMLElement | null)?.focus();
  });
}
