// Duell um zwölf: warten, warten, ziehen. Falsche Signale locken; wer zu früh zuckt, ist für die Runde raus.
// Die Reaktionszeit misst das Handy selbst (ab dem Moment, in dem das Signal dort ankommt) – so ist es auch online fair.

import type { PlayerId } from '@krawall/shared';
import { MiniGame, idle, most, rankBy } from './MiniGame';
import type { FairInput, PadInfo, Slot } from './MiniGame';

export type DuelSign = 'huhn' | 'ziege' | 'ziel' | 'zieh_nicht' | 'ding';

export interface DuelPlayer {
  id: PlayerId;
  pts: number;
  st: 'bereit' | 'zieht' | 'frueh' | 'nass' | 'sieger';
  /** Reaktionszeit in ms, 0 = keine. */
  ms: number;
}

export interface DuelState {
  t: number;
  round: number;
  rounds: number;
  phase: 'warten' | 'zieht' | 'zeigen';
  pt: number;
  sign: DuelSign | null;
  p: DuelPlayer[];
  order: PlayerId[];
}

const WINDOW = 1.5;

export class Duell extends MiniGame<DuelState> {
  readonly id = 'duell';
  state: DuelState;
  private goAt = 4;
  private fakes: { at: number; k: DuelSign }[] = [];
  private signLeft = 0;
  private readonly fool = new Map<PlayerId, number>();
  private readonly total = new Map<PlayerId, { ms: number; early: number }>();

  constructor(slots: Slot[], seed: number) {
    super(slots, seed);
    this.state = { t: 0, round: 1, rounds: 6, phase: 'warten', pt: 0, sign: null, order: [], p: slots.map((s) => ({ id: s.id, pts: 0, st: 'bereit', ms: 0 })) };
    for (const s of slots) this.total.set(s.id, { ms: 9999, early: 0 });
    this.arm();
  }

  private arm(): void {
    const s = this.state;
    s.phase = 'warten';
    s.pt = 0;
    s.sign = null;
    s.order = [];
    for (const p of s.p) {
      p.st = 'bereit';
      p.ms = 0;
    }
    this.goAt = this.range(3, 5.5);
    this.fakes = [];
    const n = s.round === 1 ? 0 : Math.floor(this.range(0, 3.4));
    for (let i = 0; i < n; i++) {
      this.fakes.push({ at: this.goAt - 0.6, k: this.pick<DuelSign>(['huhn', 'ziege', 'ziel', 'zieh_nicht', 'ding']) });
      this.goAt += this.range(1.5, 2.8);
    }
    // Lassen sich Bots reinlegen? Für alle ausrechnen: Ist ein Handy weg, zieht für diese Person auch ein Bot.
    this.fool.clear();
    for (const q of this.slots) this.fool.set(q.id, this.rnd() < 0.16 && n > 0 ? this.pick(this.fakes).at + this.range(0.25, 0.5) : this.goAt + this.range(0.26, 0.62));
  }

  step(dt: number, input: (id: PlayerId) => FairInput): void {
    const s = this.state;
    s.t += dt;
    s.pt += dt;
    if (s.phase === 'zeigen') {
      if (s.pt > 3.4) {
        if (s.round >= s.rounds) this.over = true;
        else {
          s.round++;
          this.arm();
        }
      }
      return;
    }
    this.signLeft -= dt;
    if (s.sign && this.signLeft <= 0) s.sign = null;
    const fake = this.fakes[0];
    if (s.phase === 'warten' && fake && s.pt >= fake.at) {
      this.fakes.shift();
      s.sign = fake.k;
      this.signLeft = 1.1;
      this.emit(fake.k === 'ding' ? 'ding' : fake.k === 'huhn' ? 'huhn' : 'trug');
    }
    if (s.phase === 'warten' && s.pt >= this.goAt) {
      s.phase = 'zieht';
      s.pt = 0;
      s.sign = null;
      this.emit('zieht');
      for (const p of s.p) if (p.st === 'bereit') this.buzz.push({ id: p.id, k: 'zieht' });
    }
    for (const p of s.p) {
      if (p.st !== 'bereit') continue;
      const ev = input(p.id).ev.find((e) => e.e === 'draw' || e.e === 'a' || e.e === 'swing');
      if (!ev) continue;
      const real = s.phase === 'zieht' ? s.pt : 0;
      if (s.phase === 'warten' || (ev.v === undefined && real < 0.1)) {
        p.st = 'frueh';
        this.total.get(p.id)!.early++;
        this.emit('frueh', undefined, p.id);
        this.buzz.push({ id: p.id, k: 'stun' });
        continue;
      }
      // Dem Handy glauben, solange der Wert möglich ist.
      const own = ev.e === 'draw' && ev.v !== undefined && ev.v > 0.06 && ev.v <= real + 0.05 ? ev.v : real;
      p.st = 'zieht';
      p.ms = Math.round(own * 1000);
      const best = this.total.get(p.id)!;
      best.ms = Math.min(best.ms, p.ms);
      this.emit('zog', undefined, p.id);
    }
    const open = s.p.some((p) => p.st === 'bereit');
    if (!open || (s.phase === 'zieht' && s.pt > WINDOW)) this.show();
  }

  private show(): void {
    const s = this.state;
    const drew = s.p.filter((p) => p.st === 'zieht').sort((a, b) => a.ms - b.ms);
    const double = s.round === s.rounds ? 2 : 1;
    drew.forEach((p, i) => {
      p.pts += Math.max(1, s.p.length - i) * double;
      p.st = i === 0 ? 'sieger' : 'nass';
    });
    for (const p of s.p) if (p.st === 'bereit') p.st = 'nass';
    s.order = drew.map((p) => p.id);
    s.phase = 'zeigen';
    s.pt = 0;
    s.sign = null;
    this.emit('spritz', undefined, drew[0]?.id);
    for (const p of s.p) this.buzz.push({ id: p.id, k: p.st === 'sieger' ? 'holeIn' : 'hit' });
  }

  bot(id: PlayerId): FairInput {
    const s = this.state;
    const out = idle();
    const at = this.fool.get(id) ?? 99;
    const now = s.phase === 'warten' ? s.pt : s.phase === 'zieht' ? this.goAt + s.pt : -1;
    if (now >= at) out.ev.push({ e: 'draw', v: s.phase === 'zieht' ? Math.max(0.07, at - this.goAt) : undefined });
    return out;
  }

  pad(id: PlayerId): PadInfo {
    const s = this.state;
    const p = s.p.find((q) => q.id === id);
    if (!p) return {};
    const text = { bereit: s.phase === 'zieht' ? 'ZIEHT!' : 'Warte …', zieht: `${p.ms} ms`, frueh: 'Zu früh!', nass: p.ms ? `${p.ms} ms` : 'Verschlafen!', sieger: `${p.ms} ms – am schnellsten!` }[p.st];
    return { big: text, small: `Runde ${s.round} von ${s.rounds} · ${p.pts} Punkte`, a: p.st === 'bereit' ? 1 : 0, off: p.st !== 'bereit' };
  }

  result() {
    const s = this.state;
    const fast = [...s.p].map((p) => ({ id: p.id, ms: this.total.get(p.id)!.ms })).sort((a, b) => a.ms - b.ms)[0];
    const hasty = most(s.p.map((p) => ({ id: p.id, n: this.total.get(p.id)!.early })), (p) => p.n, 2);
    const prizes = fast && fast.ms < 9999 ? [{ id: fast.id, text: `Schnellste Hand: ${fast.ms} Millisekunden` }] : [];
    if (hasty) prizes.push({ id: hasty.id, text: `Nervenbündel: ${hasty.n}-mal zu früh gezuckt` });
    return { ranks: rankBy(s.p, (p) => p.pts), prizes };
  }
}
