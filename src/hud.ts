import type * as THREE from 'three';

/** The little that is drawn over the picture: where you point, one line to begin with, and the sound. */
export class Hud {
  onMute: (quiet: boolean) => void = () => {};
  private readonly dot = document.createElement('div');
  private readonly told = document.createElement('p');
  private readonly button = document.createElement('button');
  private readonly hint = document.createElement('span');
  private quiet = false;
  private blocked = false;
  private known = false;

  constructor(place: HTMLElement) {
    this.dot.className = 'dot';
    this.told.className = 'told';
    this.told.textContent = matchMedia('(pointer: coarse)').matches
      ? 'Drag to look around. Tap where you want to go: the door, the mirror, the hatch.'
      : 'Look with the mouse. Walk with W A S D, or click where you want to go: the door, the mirror, the hatch.';
    this.button.className = 'sound';
    this.button.type = 'button';
    this.button.title = 'Mute (M)';
    this.button.setAttribute('aria-label', 'Mute');
    this.button.setAttribute('aria-pressed', 'false');
    this.button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z"/><path class="waves" d="M15.5 9a4.2 4.2 0 0 1 0 6M18 6.5a7.8 7.8 0 0 1 0 11"/><path class="off" d="m16 9.5 5 5m0-5-5 5"/></svg>';
    // The sound may already be on by the time the press ends: what counts is how it was when it began.
    let was = false;
    this.button.addEventListener('pointerdown', () => { was = this.blocked; });
    this.button.addEventListener('click', () => { if (was) { was = false; this.onMute(this.quiet); } else this.toggle(); this.button.blur(); });
    window.addEventListener('keydown', (e) => { if (e.code === 'KeyM' && !e.repeat && !e.metaKey && !e.ctrlKey) this.toggle(); });
    this.hint.className = 'hint';
    this.hint.setAttribute('role', 'status');
    place.append(this.dot, this.told, this.button, this.hint);
  }

  /** `on`: this can be used. `full`: how nearly it is chosen. */
  point(at: THREE.Vector2 | null, on: number, full: number): void {
    this.dot.style.opacity = at ? '1' : '0';
    if (!at) return;
    this.dot.style.translate = `${((at.x + 1) / 2) * innerWidth}px ${((at.y + 1) / 2) * innerHeight}px`;
    this.dot.style.setProperty('--on', String(on));
    this.dot.style.setProperty('--full', full.toFixed(3));
  }

  tell(): void { if (!this.known) this.told.classList.add('on'); }
  learned(): void { this.known = true; this.told.classList.remove('on'); }

  /** The browser keeps the page silent until it is touched. */
  silent(blocked: boolean): void {
    if (blocked === this.blocked) return;
    this.blocked = blocked;
    this.show();
  }

  private toggle(): void {
    // The first press on the crossed-out speaker is what lets the sound in, so it must not also mute it.
    if (!this.blocked) this.quiet = !this.quiet;
    this.onMute(this.quiet);
    this.show();
  }

  private show(): void {
    const off = this.quiet || this.blocked, touch = matchMedia('(pointer: coarse)').matches;
    this.button.setAttribute('aria-pressed', String(off));
    this.button.title = off ? 'Turn the sound on (M)' : 'Mute (M)';
    this.button.setAttribute('aria-label', off ? 'Turn the sound on' : 'Mute');
    const how = this.quiet ? (touch ? 'Tap the speaker to turn it on.' : 'Press M to turn it on.') : (touch ? 'Tap anywhere to turn it on.' : 'Click anywhere to turn it on.');
    this.hint.textContent = off ? `Sound is off. ${how}` : '';
  }
}
