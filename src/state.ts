// Persistencia en localStorage: la selección, una clave por mapa, y la última vista.
const key = (mapId: string) => `flagmap:${mapId}`;

export function loadSelection(mapId: string): Set<string> {
  try {
    const raw = localStorage.getItem(key(mapId));
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

export function saveSelection(mapId: string, selection: Set<string>): void {
  // setItem lanza con la cuota agotada o el almacenamiento bloqueado (modo privado,
  // políticas): la selección sigue viva en memoria, solo no sobrevive a la recarga.
  try {
    localStorage.setItem(key(mapId), JSON.stringify([...selection]));
  } catch (err) {
    console.warn('No se pudo guardar la selección', err);
  }
}

/** Última vista: ids sin validar (los mapas y modos pueden cambiar entre versiones). */
export interface SavedView {
  map?: string;
  projection?: string;
  mode?: string;
  view?: string;
}

const VIEW_KEY = 'flagmap-view';

export function loadView(): SavedView {
  try {
    return (JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') as SavedView | null) ?? {};
  } catch {
    return {};
  }
}

export function saveView(view: SavedView): void {
  try {
    localStorage.setItem(VIEW_KEY, JSON.stringify(view));
  } catch (err) {
    console.warn('No se pudo guardar la vista', err);
  }
}
