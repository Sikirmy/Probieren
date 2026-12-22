// Virtueller Joystick: Der Daumen landet irgendwo in der linken Zone, dort entsteht der Mittelpunkt.

const RADIUS = 56;
const DEAD_ZONE = 0.14;

export class Joystick {
  /** -1..1: x = rechts, y = vorwärts (Daumen nach oben). */
  x = 0;
  y = 0;
  private pointer: number | null = null;
  private originX = 0;
  private originY = 0;
  private readonly base: HTMLDivElement;
  private readonly knob: HTMLDivElement;

  /** Liegt der Daumen drauf? */
  get touched(): boolean {
    return this.pointer !== null;
  }

  /** `flat`: nur links/rechts, und die Mitte wandert mit. So lenkt man sofort um, egal wie weit der Daumen draussen war. */
  constructor(
    private readonly zone: HTMLElement,
    private readonly flat = false,
  ) {
    this.base = document.createElement('div');
    this.base.className = 'stick-base';
    this.knob = document.createElement('div');
    this.knob.className = 'stick-knob';
    this.base.appendChild(this.knob);
    zone.appendChild(this.base);

    zone.addEventListener('pointerdown', (e) => {
      if (this.pointer !== null) return;
      this.pointer = e.pointerId;
      zone.setPointerCapture(e.pointerId);
      const rect = zone.getBoundingClientRect();
      // Mittelpunkt so setzen, dass der Stick ganz in der Zone bleibt.
      this.originX = Math.min(Math.max(e.clientX - rect.left, RADIUS), rect.width - RADIUS);
      this.originY = Math.min(Math.max(e.clientY - rect.top, RADIUS), rect.height - RADIUS);
      this.base.style.left = `${this.originX}px`;
      this.base.style.top = `${this.originY}px`;
      this.base.classList.add('active');
      this.move(e);
    });
    zone.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.pointer) this.move(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.pointer) return;
      this.pointer = null;
      this.x = this.y = 0;
      this.knob.style.transform = '';
      this.base.classList.remove('active');
      // Zurück an den Ruheplatz (Mitte der Zone), damit er nicht unter der Minikarte liegen bleibt.
      this.base.style.left = '';
      this.base.style.top = '';
    };
    zone.addEventListener('pointerup', end);
    zone.addEventListener('pointercancel', end);
  }

  private move(e: PointerEvent): void {
    const rect = this.zone.getBoundingClientRect();
    let dx = e.clientX - rect.left - this.originX;
    let dy = e.clientY - rect.top - this.originY;
    if (this.flat) {
      dy = 0;
      if (Math.abs(dx) > RADIUS) {
        this.originX += dx - Math.sign(dx) * RADIUS;
        dx = Math.sign(dx) * RADIUS;
        this.base.style.left = `${this.originX}px`;
      }
    }
    const len = Math.hypot(dx, dy);
    if (len > RADIUS) {
      dx *= RADIUS / len;
      dy *= RADIUS / len;
    }
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
    // Totzone abziehen und den Rest wieder auf 0..1 strecken.
    const amount = Math.min(len, RADIUS) / RADIUS;
    const scaled = amount < DEAD_ZONE ? 0 : (amount - DEAD_ZONE) / (1 - DEAD_ZONE);
    this.x = len > 0 ? (dx / Math.min(len, RADIUS)) * scaled : 0;
    this.y = len > 0 ? (-dy / Math.min(len, RADIUS)) * scaled : 0;
  }
}
