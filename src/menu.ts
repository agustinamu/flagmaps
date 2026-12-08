// Menú contextual (clic derecho) y avisos efímeros (toast). Genéricos y
// mínimos: el mapa los usa para las acciones de bandera sin depender del
// tooltip flotante, imposible de alcanzar con el ratón.

export interface MenuItem {
  label: string;
  run: () => void;
}

let openMenu: HTMLElement | null = null;
let onKey: ((e: KeyboardEvent) => void) | null = null;
let opener: HTMLElement | SVGElement | null = null;

function closeMenu(restoreFocus = false): void {
  openMenu?.remove();
  openMenu = null;
  if (onKey) {
    document.removeEventListener('keydown', onKey);
    onKey = null;
  }
  // Devolver el foco a quien abrió el menú al cerrarlo con Esc o Tab y al elegir un
  // ítem (si no, cae en <body> y el teclado vuelve al principio del documento). Al
  // cerrar con un clic fuera no: el foco lo gana el elemento pulsado.
  if (restoreFocus) opener?.focus();
  opener = null;
}

/** `origin`: elemento al que vuelve el foco al cerrar (por defecto, el enfocado al abrir). */
export function showContextMenu(
  x: number,
  y: number,
  items: MenuItem[],
  origin?: HTMLElement | SVGElement,
): void {
  closeMenu();
  opener = origin ?? (document.activeElement as HTMLElement | null);
  const menu = document.createElement('div');
  menu.className = 'ctx-menu';
  menu.setAttribute('role', 'menu');
  const buttons: HTMLButtonElement[] = [];
  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('role', 'menuitem');
    btn.tabIndex = -1; // la navegación va por flechas, no por Tab
    btn.textContent = item.label;
    btn.addEventListener('click', () => {
      closeMenu(true);
      item.run();
    });
    menu.appendChild(btn);
    buttons.push(btn);
  }
  document.body.appendChild(menu);
  openMenu = menu;

  // Posicionar pegado al cursor sin salirse de la ventana.
  const pad = 6;
  const r = menu.getBoundingClientRect();
  const left = Math.min(x, innerWidth - r.width - pad);
  const top = Math.min(y, innerHeight - r.height - pad);
  menu.style.left = `${Math.max(pad, left)}px`;
  menu.style.top = `${Math.max(pad, top)}px`;

  // Foco al primer ítem: el menú es operable por teclado desde que se abre.
  buttons[0]?.focus();
  const focusItem = (i: number) => buttons[(i + buttons.length) % buttons.length]?.focus();

  // Cerrar al interactuar fuera. pointerdown (captura) cubre clic y arrastre;
  // el menú vive un tick para que su propio clic no lo cierre antes de tiempo.
  // Se compara con el menú abierto AHORA, no con este: si se abrió otro antes de
  // que este listener se consumiera, pulsar dentro del nuevo no debe cerrarlo.
  const onAway = (e: Event) => {
    if (!openMenu?.contains(e.target as Node)) closeMenu();
  };
  const handleKey = (e: KeyboardEvent) => {
    const idx = buttons.indexOf(document.activeElement as HTMLButtonElement);
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        closeMenu(true);
        break;
      case 'ArrowDown':
        e.preventDefault();
        focusItem(idx + 1);
        break;
      case 'ArrowUp':
        e.preventDefault();
        focusItem(idx - 1);
        break;
      case 'Home':
        e.preventDefault();
        focusItem(0);
        break;
      case 'End':
        e.preventDefault();
        focusItem(buttons.length - 1);
        break;
      case 'Tab':
        // Salir del menú lo cierra. El foco vuelve antes a quien lo abrió y el Tab
        // (sin preventDefault) sigue desde ahí, no desde el principio del documento.
        closeMenu(true);
        break;
    }
  };
  onKey = handleKey;
  setTimeout(() => {
    if (openMenu !== menu) return; // cerrado o sustituido en este mismo tick
    document.addEventListener('pointerdown', onAway, { capture: true, once: true });
    window.addEventListener('scroll', () => closeMenu(), { once: true, capture: true });
    document.addEventListener('keydown', handleKey);
  });
}

// Se crea al cargar el módulo (no perezosamente) para que la live region ya
// exista en el árbol de accesibilidad antes del primer cambio de texto.
const toastEl = document.createElement('div');
toastEl.className = 'toast';
toastEl.setAttribute('role', 'status');
document.body.appendChild(toastEl);
let toastTimer = 0;

export function toast(message: string, kind: 'ok' | 'bad' = 'ok'): void {
  toastEl.textContent = message;
  toastEl.dataset.kind = kind;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 2200);
}
