/**
 * Entrées brutes : clavier et souris.
 *
 * Cette classe ne décide de rien : elle mémorise ce qui s'est passé (touches enfoncées,
 * clics, molette) et le GameClient l'interroge une fois par image. Les touches sont
 * identifiées par le caractère qu'elles portent (« q », « y »), pas par leur position :
 * sur un clavier AZERTY, la touche marquée « Q » lance donc bien la compétence Q.
 */

export interface PointerState {
  /** Position dans le canvas, en pixels CSS. */
  x: number;
  y: number;
  /** Faux quand le curseur est hors du canvas (ou au-dessus de l'interface). */
  inside: boolean;
}

export interface ClickEvent {
  x: number;
  y: number;
  button: number;
}

/** Noms de touches normalisés : lettres en minuscules, « Space » pour la barre d'espace. */
function keyName(e: KeyboardEvent): string {
  if (e.key === ' ') return 'Space';
  return e.key.length === 1 ? e.key.toLowerCase() : e.key;
}

const PREVENT_DEFAULT = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class Input {
  readonly pointer: PointerState = { x: 0, y: 0, inside: false };

  private readonly down = new Set<string>();
  private pressed: string[] = [];
  private clicks: ClickEvent[] = [];
  private wheel = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    canvas.addEventListener('pointermove', this.onPointerMove);
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerleave', this.onPointerLeave);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.onContextMenu);
  }

  isDown(key: string): boolean {
    return this.down.has(key);
  }

  /** Touches pressées depuis le dernier appel (sans les répétitions automatiques). */
  takePressed(): string[] {
    const out = this.pressed;
    this.pressed = [];
    return out;
  }

  takeClicks(): ClickEvent[] {
    const out = this.clicks;
    this.clicks = [];
    return out;
  }

  /** Cumul de la molette depuis le dernier appel (positif = vers le bas). */
  takeWheel(): number {
    const out = this.wheel;
    this.wheel = 0;
    return out;
  }

  /** Oublie tout ce qui est en attente (utile à la reprise après une pause). */
  clear(): void {
    this.down.clear();
    this.pressed = [];
    this.clicks = [];
    this.wheel = 0;
  }

  destroy(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointerleave', this.onPointerLeave);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    // Les raccourcis du navigateur (Ctrl+R, Alt+Tab...) ne nous concernent pas.
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const key = keyName(e);
    if (PREVENT_DEFAULT.has(key)) e.preventDefault();
    if (e.repeat) return;
    this.down.add(key);
    this.pressed.push(key);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.down.delete(keyName(e));
  };

  /** Si la fenêtre perd le focus on ne recevra pas les relâchements : on évite les touches « collées ». */
  private readonly onBlur = (): void => {
    this.down.clear();
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    this.updatePointer(e);
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.updatePointer(e);
    this.clicks.push({ x: this.pointer.x, y: this.pointer.y, button: e.button });
  };

  private readonly onPointerLeave = (): void => {
    this.pointer.inside = false;
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    // deltaMode 1 = lignes : on convertit en pixels pour avoir la même sensibilité partout.
    this.wheel += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaY;
  };

  private readonly onContextMenu = (e: Event): void => {
    e.preventDefault();
  };

  private updatePointer(e: PointerEvent): void {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = e.clientX - rect.left;
    this.pointer.y = e.clientY - rect.top;
    this.pointer.inside = true;
  }
}
