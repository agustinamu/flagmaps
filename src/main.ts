import './style.css';
import {
  MAPS,
  DEFAULT_PROJECTIONS,
  PROJECTION_LABELS,
  type MapDef,
  type ProjectionDef,
  type ProjectionType,
} from './data/maps';
import { loadMap, type CountryEl, type LoadedMap } from './geo';
import {
  applyFlag,
  removeFlag,
  flagThumbUrl,
  countryClusters,
  mainCluster,
  syncPressed,
} from './flags';
import { loadSelection, loadView, saveSelection, saveView } from './state';
import { enableZoomPan, type ZoomPan } from './zoompan';
import { exportPNG, exportSVG } from './exporter';
import {
  loadStats,
  formatValue,
  yearLabel,
  isMetric,
  METRICS,
  type Metric,
  type StatsFile,
} from './stats';
import {
  paintChoropleth,
  clearChoropleth,
  legendInfo,
  renderLegend,
  type Choropleth,
  type LegendInfo,
} from './choropleth';
import { renderRanking, highlightRanking } from './ranking';
import { renderCompare, highlightCompare } from './compare';
import { copyFlagPng, downloadFlagSvg } from './flagexport';
import { showContextMenu, toast } from './menu';
import { setStop } from './roving';
import { countryNear } from './pick';
import { alphabetical, countryCenter, neighbour } from './mapnav';

const $ = <T extends HTMLElement>(sel: string): T => {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error(`Falta el elemento ${sel}`);
  return el;
};

const container = $('#map-viewport');
const tooltip = $('#tooltip');
const ttFlag = $<HTMLImageElement>('#tt-flag');
const ttName = $('#tt-name');
const ttStats = $('#tt-stats');
const countEl = $('#count');
const countLive = $('#count-live');
const totalEl = $('#total');
const searchInput = $<HTMLInputElement>('#search');
const mapSelect = $<HTMLSelectElement>('#map-select');
const projSelect = $<HTMLSelectElement>('#proj-select');
const modeBar = $('#mode-bar');
const viewBar = $('#view-bar');
const legend = $('#legend');
const compareEl = $('#compare');
const rankingEl = $('#ranking');
const rankingTitle = $('#ranking-title');
const rankingList = $('#ranking-list');
const datalist = $('#country-list');

type Mode = 'flags' | Metric;
type View = 'list' | 'strip';

interface Ctx {
  def: MapDef;
  map: LoadedMap;
  selected: Set<string>;
  zoomPan: ZoomPan;
}
let ctx: Ctx; // sin asignar hasta que se monta el primer mapa
let mode: Mode = 'flags';
let view: View = 'list';
let choropleth: Choropleth | undefined;
let stats: StatsFile | undefined; // para el tooltip en cualquier modo
let currentProjection: ProjectionDef = DEFAULT_PROJECTIONS.world ?? { type: 'equalEarth' };
// Último país enfocado: parada de tabulación del mapa, también tras cambiar de
// mapa o de proyección si el país sigue en él.
let lastFocusedIso = '';
// Pulsación larga (táctil) que abre el menú de exportar bandera.
const LONG_PRESS_MS = 500;

function updateCounter(): void {
  const n = ctx.selected.size;
  countEl.textContent = String(n);
  // El número a secas no dice nada a un lector de pantalla: la región viva lleva la frase.
  countLive.textContent = `${n} ${n === 1 ? 'bandera' : 'banderas'} de ${ctx.map.countries.size}`;
}

function persist(): void {
  saveSelection(ctx.def.id, ctx.selected);
  updateCounter();
}

// `restoring`: la bandera ya estaba guardada. Si no se descarga sigue guardada (se
// reintenta al recargar o al tocar el país); solo se revierte una recién elegida.
async function select(c: CountryEl, restoring = false): Promise<boolean> {
  // El mapa y la selección de ESTA llamada: tras el await, ctx puede ser otro mapa.
  const { map, selected } = ctx;
  selected.add(c.iso);
  // Feedback mientras se descarga/rasteriza la bandera (algunas pesan >200 KB).
  c.el.classList.add('loading');
  try {
    await applyFlag(map.svg, c);
    // Deseleccionado mientras cargaba (segundo clic, «Limpiar» durante «Todas»):
    // la bandera recién pintada sobra; sin esto quedaba puesta con el contador a 0.
    if (!selected.has(c.iso)) removeFlag(map.svg, c);
    return true;
  } catch (err) {
    // Bandera inaccesible (red caída, SVG ausente): revertir, no dejar estado fantasma.
    if (!restoring) selected.delete(c.iso);
    console.error(err);
    return false;
  } finally {
    c.el.classList.remove('loading');
  }
}

// Pinta las banderas guardadas del mapa recién montado.
async function restoreFlags(): Promise<void> {
  const here = ctx;
  const restored = await Promise.all(
    [...here.selected].map((iso) => {
      const c = here.map.countries.get(iso);
      if (c) return select(c, true);
      here.selected.delete(iso);
      return true;
    }),
  );
  const missing = restored.filter((ok) => !ok).length;
  if (!missing || ctx !== here) return;
  toast(
    `${missing} ${missing === 1 ? 'bandera guardada no cargó' : 'banderas guardadas no cargaron'}. Recarga para reintentarlo`,
    'bad',
  );
}

// Guardada pero sin pintar ni cargando: su descarga falló al restaurar el mapa.
function isMissing(c: CountryEl): boolean {
  const { classList } = c.el;
  return !classList.contains('has-flag') && !classList.contains('loading');
}

// Pone banderas y guarda la selección en el mapa donde se pidió, aunque se cambie de
// mapa antes de que lleguen: se guarda ya, y los fallos solo se descuentan si se sigue
// en él (si no, quedan como guardadas pendientes y se reintentan al volver).
// Devuelve cuántas fallaron.
async function addFlags(countries: CountryEl[]): Promise<number> {
  const here = ctx;
  const loading = countries.map((c) => select(c));
  saveSelection(here.def.id, here.selected);
  const results = await Promise.all(loading);
  if (ctx === here) persist();
  return results.filter((ok) => !ok).length;
}

async function toggle(c: CountryEl): Promise<void> {
  if (ctx.selected.has(c.iso) && !isMissing(c)) {
    ctx.selected.delete(c.iso);
    removeFlag(ctx.map.svg, c);
    persist();
  } else if (await addFlags([c])) {
    toast(`No se pudo cargar la bandera de ${c.name}`, 'bad');
  }
}

async function copyFlag(c: CountryEl): Promise<void> {
  try {
    await copyFlagPng(c.iso);
    toast(`Bandera de ${c.name} copiada (PNG)`);
  } catch (err) {
    console.error(err);
    toast('No se pudo copiar la bandera', 'bad');
  }
}

async function downloadFlag(c: CountryEl): Promise<void> {
  try {
    await downloadFlagSvg(c.iso, c.name);
    toast(`SVG de ${c.name} descargado`);
  } catch (err) {
    console.error(err);
    toast('No se pudo descargar el SVG', 'bad');
  }
}

function countryFromEvent(e: Event): CountryEl | undefined {
  const target = (e.target as Element).closest<SVGGElement>('.country');
  return target ? ctx.map.countries.get(target.id) : undefined;
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function flash(c: CountryEl): void {
  c.el.classList.remove('flash');
  void c.el.getBBox(); // reinicia la animación
  c.el.classList.add('flash');
}

// Centra la vista en la masa principal del país (Francia → el hexágono).
function focusCountry(c: CountryEl): void {
  const main = mainCluster(countryClusters(ctx.map.svg, c));
  if (!main) return;
  ctx.zoomPan.focus(main.box);
  flash(c);
}

// Clic en la lista o en la tira: localizar el país en el mapa.
function selectFromViews(iso: string): void {
  const c = ctx.map.countries.get(iso);
  if (!c) return;
  focusCountry(c);
  highlightRanking(rankingList, iso);
  highlightCompare(compareEl, iso);
}

// Aplica el modo activo al mapa cargado: banderas o choropleth de una métrica
// (los rellenos de bandera quedan intactos debajo; el CSS de .data-mode manda).
async function applyMode(): Promise<void> {
  if (!ctx) return; // aún no hay mapa: showMap aplica el modo al montarlo
  tooltip.hidden = true;
  if (mode === 'flags') {
    ctx.map.svg.classList.remove('data-mode');
    for (const c of ctx.map.countries.values()) syncPressed(ctx.map.svg, c);
    document.body.classList.remove('mode-data');
    clearChoropleth(ctx.map);
    choropleth = undefined;
    legend.hidden = true;
    rankingEl.hidden = true;
    compareEl.hidden = true;
    return;
  }
  const asked = mode;
  try {
    stats = await loadStats();
  } catch (err) {
    console.error(err);
    // Sin datos no hay nada que pintar: volver a las banderas, no dejar activo un modo vacío.
    if (mode === asked) {
      setMode('flags');
      toast('No se pudieron cargar los datos. Vuelve a intentarlo', 'bad');
    }
    return;
  }
  if (mode !== asked) return; // otro modo elegido mientras cargaban
  choropleth = paintChoropleth(ctx.map, stats, mode);
  ctx.map.svg.classList.add('data-mode');
  // En modo datos Enter resalta, no alterna: los países dejan de anunciarse como «pulsado».
  for (const c of ctx.map.countries.values()) syncPressed(ctx.map.svg, c);
  document.body.classList.add('mode-data');
  renderLegend(legend, legendInfo(mode, choropleth, stats));
  if (view === 'list') {
    rankingTitle.textContent = METRICS[mode].name;
    renderRanking(rankingList, ctx.map, mode, choropleth, selectFromViews);
    rankingEl.hidden = false;
    compareEl.hidden = true;
  } else {
    renderCompare(compareEl, ctx.map, mode, choropleth, stats, selectFromViews);
    compareEl.hidden = false;
    rankingEl.hidden = true;
  }
}

function rememberView(): void {
  saveView({ map: mapSelect.value, projection: projSelect.value, mode, view });
}

function setView(v: View): void {
  view = v;
  for (const b of viewBar.querySelectorAll<HTMLElement>('.view')) {
    const on = b.dataset.view === v;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  }
  void applyMode();
}

function setMode(m: Mode): void {
  mode = m;
  for (const b of modeBar.querySelectorAll<HTMLElement>('.mode')) {
    const on = b.dataset.mode === m;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  }
  void applyMode();
}

// Rellena las tres métricas del tooltip y resalta la del modo activo.
function fillTooltipStats(iso: string): void {
  const s = stats?.countries[iso];
  ttStats.hidden = !s;
  if (!s) return;
  for (const row of ttStats.querySelectorAll<HTMLElement>('[data-metric]')) {
    const metric = row.dataset.metric as Metric;
    const dd = row.querySelector('dd');
    if (dd) {
      const year = metric === 'density' ? '' : ` · ${yearLabel(metric, s)}`;
      dd.textContent = `${formatValue(metric, METRICS[metric].value(s))}${year}`;
    }
    row.classList.toggle('hl', metric === mode);
  }
}

function fillTooltip(c: CountryEl): void {
  ttName.textContent = c.name;
  ttFlag.src = flagThumbUrl(c.iso);
  fillTooltipStats(c.iso);
}

// Coloca el tooltip pegado a (clientX, clientY) sin salirse de la ventana.
function positionTooltip(clientX: number, clientY: number): void {
  tooltip.hidden = false;
  const pad = 14;
  let x = clientX + pad;
  let y = clientY + pad;
  if (x + tooltip.offsetWidth > innerWidth) x = clientX - pad - tooltip.offsetWidth;
  if (y + tooltip.offsetHeight > innerHeight) y = clientY - pad - tooltip.offsetHeight;
  // En el móvil puede no caber a ningún lado del punto: pegado al borde, nunca fuera.
  const edge = 8;
  tooltip.style.left = `${Math.max(edge, Math.min(x, innerWidth - tooltip.offsetWidth - edge))}px`;
  tooltip.style.top = `${Math.max(edge, y)}px`;
}

// Tooltip del país enfocado con el teclado, junto al centro de su masa principal
// (la bbox del <g> de Francia abarca la Guayana: 375×301 px de rectángulo).
function showFocusTooltip(c: CountryEl): void {
  const p = countryCenter(ctx.map, c);
  const m = ctx.map.svg.getScreenCTM();
  if (!p || !m) return;
  const at = new DOMPoint(p.x, p.y).matrixTransform(m);
  fillTooltip(c);
  positionTooltip(at.x, at.y);
}

function openFlagMenu(c: CountryEl, clientX: number, clientY: number): void {
  showContextMenu(
    clientX,
    clientY,
    [
      { label: `Copiar bandera PNG · ${c.name}`, run: () => void copyFlag(c) },
      { label: 'Descargar SVG (Canva Uploads / Word)', run: () => void downloadFlag(c) },
    ],
    c.el, // al cerrar, el foco vuelve al país (en táctil no estaba enfocado al abrir)
  );
}

let loadSeq = 0;

// Aviso en el hueco del mapa; con `retry`, el error se queda a la vista con su botón.
function showMapMessage(text: string, retry?: () => void): void {
  const box = document.createElement('div');
  box.className = 'map-message';
  box.setAttribute('role', retry ? 'alert' : 'status');
  box.append(text);
  if (retry) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Reintentar';
    btn.addEventListener('click', retry);
    box.append(btn);
  }
  container.replaceChildren(box);
}

async function showMap(def: MapDef, projection: ProjectionDef): Promise<void> {
  const seq = ++loadSeq;
  showMapMessage('Cargando mapa…');
  let map: LoadedMap;
  try {
    map = await loadMap(def, projection);
  } catch (err) {
    console.error(err);
    if (seq === loadSeq) {
      showMapMessage('No se pudo cargar el mapa.', () => void showMap(def, projection));
    }
    return;
  }
  // El usuario cambió de mapa mientras este cargaba: no se monta (antes loadMap
  // lo montaba siempre y una carga lenta pisaba el mapa elegido después).
  if (seq !== loadSeq) return;
  container.replaceChildren(map.svg);
  // Lienzo original, para exportar; el encuadre en pantalla lo ajusta enableZoomPan.
  map.svg.dataset.homeViewbox = map.svg.getAttribute('viewBox') ?? '';
  const selected = loadSelection(def.id);
  let pressTimer = 0;
  let longPressed = false;
  // País bajo el dedo, resuelto al posarlo (ver countryNear); null si es mar. Sin definir
  // si el click llega sin dedo (lector de pantalla): entonces vale su propio destino.
  let touched: CountryEl | null | undefined;
  const zoomPan = enableZoomPan(map.svg, () => {
    // Empieza un paneo o una pinza: el tooltip del toque se quedaría fijo mientras
    // el mapa se mueve debajo, y el dedo ya no está haciendo una pulsación larga.
    tooltip.hidden = true;
    clearTimeout(pressTimer);
  });
  ctx = { def, map, selected, zoomPan };
  // Roving tabindex: una sola parada de tabulación para los 236 países.
  setStop(map.svg, (map.countries.get(lastFocusedIso) ?? alphabetical(map)[0])?.el);

  totalEl.textContent = String(map.countries.size);
  updateCounter();

  datalist.replaceChildren(
    ...[...map.countries.values()].map((c) => {
      const opt = document.createElement('option');
      opt.value = c.name;
      return opt;
    }),
  );

  // Acción de un país (clic o Enter/Espacio): togglear bandera o, en modo datos,
  // resaltarlo en el ranking/comparación.
  const activateCountry = (c: CountryEl): void => {
    if (mode === 'flags') void toggle(c);
    else {
      highlightRanking(rankingList, c.iso);
      highlightCompare(compareEl, c.iso);
    }
  };

  map.svg.addEventListener('click', (e) => {
    if (ctx.zoomPan.wasDragged()) return;
    if (longPressed) return; // el toque que abrió el menú no pone además la bandera
    // En táctil no hay hover: el tooltip (nombre y datos) solo aparece al tocar.
    const touch = matchMedia('(hover: none)').matches;
    const c = touched === undefined ? countryFromEvent(e) : touched;
    touched = undefined;
    if (!c) {
      if (touch) tooltip.hidden = true;
      return;
    }
    activateCountry(c);
    if (touch) {
      fillTooltip(c);
      positionTooltip(e.clientX, e.clientY);
    }
  });

  // Teclado, con el foco en un país:
  //   Enter/Espacio  mismo efecto que el clic
  //   flechas        país vecino más cercano en esa dirección (roving tabindex)
  //   Inicio/Fin     primer y último país por orden alfabético
  //   + − 0          acercar, alejar y recentrar (el zoom no depende del ratón)
  map.svg.addEventListener('keydown', (e) => {
    const c = countryFromEvent(e);
    if (!c || e.ctrlKey || e.metaKey || e.altKey) return; // Ctrl/⌘ + − 0 son del navegador
    let to: CountryEl | undefined;
    switch (e.key) {
      case 'Enter':
      case ' ':
        e.preventDefault(); // Espacio no debe desplazar la página
        // Sin autorrepetición: mantener la tecla alternaba la bandera en bucle.
        if (!e.repeat) activateCountry(c);
        return;
      case 'ArrowLeft':
      case 'ArrowRight':
      case 'ArrowUp':
      case 'ArrowDown':
        to = neighbour(map, c, e.key);
        break;
      case 'Home':
        to = alphabetical(map)[0];
        break;
      case 'End':
        to = alphabetical(map).at(-1);
        break;
      case '+':
      case '=': // la tecla de + sin Mayús en teclados ANSI
        zoomPan.zoomBy(0.8, countryCenter(map, c));
        break;
      case '-':
        zoomPan.zoomBy(1.25, countryCenter(map, c));
        break;
      case '0':
        zoomPan.reset();
        break;
      default:
        return;
    }
    e.preventDefault();
    if (to) to.el.focus();
    else if (c.el.matches(':focus-visible')) showFocusTooltip(c); // el zoom lo ha movido
  });

  // Clic derecho sobre un país: copiar su bandera (PNG, pegable en Canva/chat)
  // o descargar el SVG vectorial. Menú fijo porque el tooltip flotante sigue
  // al cursor y no se puede pulsar.
  map.svg.addEventListener('contextmenu', (e) => {
    const c = countryFromEvent(e);
    if (!c) return;
    e.preventDefault();
    clearTimeout(pressTimer); // Android sí emite contextmenu en la pulsación larga
    openFlagMenu(c, e.clientX, e.clientY);
  });

  // Pulsación larga: iOS no emite contextmenu, y sin esto no había forma de
  // exportar una bandera. Se cancela al levantar el dedo, al poner otro o al
  // arrastrar (callback de enableZoomPan, misma holgura que el paneo).
  map.svg.addEventListener('pointerdown', (e) => {
    clearTimeout(pressTimer);
    longPressed = false;
    touched = undefined;
    if (e.pointerType !== 'touch' || !e.isPrimary) return;
    const { clientX, clientY } = e;
    const c = countryNear(map, clientX, clientY);
    touched = c ?? null;
    if (!c) return;
    pressTimer = window.setTimeout(() => {
      longPressed = true;
      tooltip.hidden = true;
      openFlagMenu(c, clientX, clientY);
    }, LONG_PRESS_MS);
  });
  for (const type of ['pointerup', 'pointercancel'] as const) {
    map.svg.addEventListener(type, () => clearTimeout(pressTimer));
  }

  let hoveredKey = '';
  map.svg.addEventListener('mousemove', (e) => {
    const c = countryFromEvent(e);
    if (!c) {
      tooltip.hidden = true;
      hoveredKey = '';
      return;
    }
    const key = `${c.iso}:${mode}`;
    if (key !== hoveredKey) {
      hoveredKey = key;
      fillTooltip(c);
    }
    positionTooltip(e.clientX, e.clientY);
  });
  map.svg.addEventListener('mouseleave', () => {
    tooltip.hidden = true;
    hoveredKey = '';
  });

  // Al final y sin esperarlas: con muchas guardadas tardan (13 s con 236 en un móvil
  // con red lenta) y hasta ahora el mapa se veía pero no respondía mientras tanto.
  void restoreFlags();
  await applyMode();
}

function init(): void {
  // Poblar selector de mapa (regiones geográficas) - todos los mapas disponibles
  mapSelect.replaceChildren(
    ...MAPS.map((m) => {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = m.name;
      return opt;
    }),
  );

  // Poblar selector de proyección con todas las proyecciones conocidas
  const allProjTypes = Object.keys(PROJECTION_LABELS) as ProjectionType[];
  projSelect.replaceChildren(
    ...allProjTypes.map((type) => {
      const opt = document.createElement('option');
      opt.value = type;
      opt.textContent = PROJECTION_LABELS[type];
      return opt;
    }),
  );

  // Se retoma la última vista; lo que ya no exista cae en el valor por defecto.
  const saved = loadView();
  const initialMap = MAPS.find((m) => m.id === saved.map) ?? MAPS[0];
  mapSelect.value = initialMap.id;
  currentProjection = DEFAULT_PROJECTIONS[initialMap.id] ?? { type: 'equalEarth' };
  const savedType = allProjTypes.find((t) => t === saved.projection);
  if (savedType) currentProjection = { ...currentProjection, type: savedType };
  projSelect.value = currentProjection.type;
  setView(saved.view === 'strip' ? 'strip' : 'list');
  setMode(saved.mode && isMetric(saved.mode) ? saved.mode : 'flags');

  // Foco de los países. Los listeners van en el contenedor (HTML) y no en el <svg>:
  // Blink hace enfocable, y parada de Tab, a un elemento SVG con listeners de foco.
  container.addEventListener('focusin', (e) => {
    const c = countryFromEvent(e);
    if (!c) return;
    const { map, zoomPan } = ctx;
    setStop(map.svg, c.el);
    lastFocusedIso = c.iso;
    // Solo foco de teclado: el clic del ratón también enfoca el país, y su tooltip
    // ya sigue al cursor (este lo desplazaba al centro del país).
    if (!c.el.matches(':focus-visible')) return;
    // Con el mapa ampliado, el país enfocado puede quedar fuera del encuadre.
    const main = mainCluster(countryClusters(map.svg, c));
    if (main) zoomPan.reveal(main.box);
    // Nombre y datos del país enfocado (como el hover): la silueta resaltada de
    // un país minúsculo es difícil de seguir.
    showFocusTooltip(c);
  });
  container.addEventListener('focusout', () => {
    tooltip.hidden = true;
  });

  mapSelect.addEventListener('change', () => {
    const def = MAPS.find((m) => m.id === mapSelect.value);
    if (def) {
      // Al cambiar de mapa, volver a la proyección por defecto de ese mapa.
      currentProjection = DEFAULT_PROJECTIONS[def.id] ?? { type: 'equalEarth' };
      projSelect.value = currentProjection.type;
      rememberView();
      void showMap(def, currentProjection);
    }
  });

  projSelect.addEventListener('change', () => {
    // Conserva rotate/parallels de la proyección actual (útil si ya eran cónicas).
    currentProjection = { ...currentProjection, type: projSelect.value as ProjectionType };
    rememberView();
    // El mapa elegido, no ctx.def: si el último no cargó, ctx sigue siendo el anterior.
    void showMap(MAPS.find((m) => m.id === mapSelect.value) ?? MAPS[0], currentProjection);
  });

  modeBar.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button[data-mode]');
    if (!btn) return;
    const m = btn.dataset.mode ?? 'flags';
    setMode(isMetric(m) ? m : 'flags');
    rememberView();
  });

  viewBar.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLButtonElement>('button[data-view]');
    if (!btn) return;
    setView(btn.dataset.view === 'strip' ? 'strip' : 'list');
    rememberView();
  });

  // La búsqueda LOCALIZA, no alterna: trae el país a la vista y, en modo banderas,
  // le pone la bandera si no la tiene (nunca la quita: para eso está el clic).
  searchInput.addEventListener('change', async () => {
    const typed = searchInput.value.trim();
    const query = normalize(typed);
    if (!query) return;
    // Nombre exacto o, si no, prefijo único («fran» → Francia), sin acentos ni mayúsculas.
    // Si nada empieza así, vale el inicio de cualquier palabra («vatic» → Ciudad del Vaticano).
    const countries = [...ctx.map.countries.values()];
    const starts = countries.filter((c) => normalize(c.name).startsWith(query));
    const wordStart = (c: { name: string }) =>
      (' ' + normalize(c.name).replace(/[-–'’]/g, ' ')).includes(' ' + query);
    const pool = starts.length ? starts : countries.filter(wordStart);
    const match =
      pool.find((c) => normalize(c.name) === query) ?? (pool.length === 1 ? pool[0] : undefined);
    if (!match) {
      toast(
        pool.length
          ? `${pool.length} países coinciden con «${typed}»: escribe más letras`
          : 'País no encontrado',
        'bad',
      );
      return;
    }
    searchInput.value = '';
    if (mode !== 'flags') {
      selectFromViews(match.iso);
      return;
    }
    focusCountry(match);
    // El foco sigue en el buscador (para encadenar búsquedas), pero el mapa queda
    // apuntando al país: Tab hasta el mapa cae en él. El toast (role=status) lo anuncia.
    setStop(ctx.map.svg, match.el);
    lastFocusedIso = match.iso;
    if (ctx.selected.has(match.iso) && !isMissing(match)) {
      toast(`${match.name} ya tiene bandera`);
      return;
    }
    const failed = await addFlags([match]);
    if (failed) toast(`No se pudo cargar la bandera de ${match.name}`, 'bad');
    else toast(`Bandera de ${match.name} puesta`);
  });

  $('#btn-all').addEventListener('click', async (e) => {
    const btn = e.currentTarget as HTMLButtonElement;
    btn.disabled = true;
    try {
      const failed = await addFlags(
        [...ctx.map.countries.values()].filter((c) => !ctx.selected.has(c.iso) || isMissing(c)),
      );
      if (failed) {
        toast(`${failed} ${failed === 1 ? 'bandera no cargó' : 'banderas no cargaron'}`, 'bad');
      }
    } finally {
      btn.disabled = false;
    }
  });

  $('#btn-clear').addEventListener('click', () => {
    if (ctx.selected.size > 10 && !confirm('¿Quitar todas las banderas?')) return;
    for (const c of ctx.map.countries.values()) removeFlag(ctx.map.svg, c);
    ctx.selected.clear();
    persist();
  });

  $('#btn-reset-view').addEventListener('click', () => ctx.zoomPan.reset());
  // En los modos de datos, el fichero lleva su leyenda: fuera de la página no se entiende sin ella.
  const exportLegend = (): LegendInfo | undefined => {
    if (mode === 'flags' || !choropleth || !stats) return undefined;
    const info = legendInfo(mode, choropleth, stats);
    return { ...info, title: `${info.title} · ${ctx.def.name}` };
  };
  $('#btn-svg').addEventListener('click', () =>
    exportSVG(ctx.map.svg, ctx.def.id, exportLegend()),
  );
  $('#btn-png').addEventListener('click', () =>
    void exportPNG(ctx.map.svg, ctx.def.id, exportLegend()).catch(() => toast('No se pudo exportar PNG', 'bad')),
  );

  // Cabecera plegable (solo en táctil estrecho o de poca altura, ver style.css). Tocar el mapa los cierra sin pintar bandera.
  const menuBtn = $('#btn-menu');
  const setMenu = (open: boolean) => {
    document.body.classList.toggle('menu-open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
  };
  menuBtn.addEventListener('click', () => setMenu(!document.body.classList.contains('menu-open')));
  $('#content').addEventListener(
    'click',
    (e) => {
      if (!document.body.classList.contains('menu-open')) return;
      e.stopPropagation();
      setMenu(false);
    },
    true,
  );
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setMenu(false);
  });

  // Pantalla completa: en la tablet, la barra de Chrome y la de Android se comen
  // ~120 px de alto. Sin soporte (iPhone), el botón queda oculto.
  const fsBtn = $('#btn-fullscreen');
  if (document.fullscreenEnabled) {
    fsBtn.hidden = false;
    fsBtn.addEventListener('click', () => {
      const req = document.fullscreenElement
        ? document.exitFullscreen()
        : document.documentElement.requestFullscreen();
      req.catch(() => toast('No se pudo cambiar a pantalla completa', 'bad'));
    });
    document.addEventListener('fullscreenchange', () =>
      fsBtn.setAttribute('aria-pressed', String(!!document.fullscreenElement)),
    );
  }

  loadStats()
    .then((s) => (stats = s))
    .catch(console.error);

  void showMap(initialMap, currentProjection);
}

init();
