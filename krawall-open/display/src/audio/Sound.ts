// Ton auf dem grossen Bildschirm: alle Effekte und die Musik werden mit der Web Audio API erzeugt –
// keine Dateien, keine fremden Samples. Browser erlauben Ton erst nach einer Berührung oder einem
// Tastendruck; bis dahin bleibt alles stumm (unlock()).

type Wave = OscillatorType;

export type MusicMood = 'off' | 'lobby' | 'play' | 'final' | 'result';

/** Gespeicherte Lautstärke-Schalter des Displays. */
const STORE_KEY = 'krawall.audio';

/** Akkordfolge (Halbtöne über C): I – V – vi – IV, je ein Takt. */
const CHORDS = [
  [0, 4, 7],
  [7, 11, 14],
  [9, 12, 16],
  [5, 9, 12],
];
/** Melodie-Bausteine je Takt (Stufen im Akkord, -1 = Pause), 8 Achtel. */
const LEAD = [
  [0, -1, 1, 2, -1, 1, 0, -1],
  [2, -1, 1, -1, 0, 1, 2, -1],
  [1, 2, -1, 2, 1, -1, 0, -1],
  [0, -1, 0, 1, 2, -1, 1, -1],
];

interface MoodDef {
  bpm: number;
  drums: boolean;
  lead: boolean;
  /** Transposition in Halbtönen. */
  key: number;
  volume: number;
}

const MOODS: Record<Exclude<MusicMood, 'off'>, MoodDef> = {
  lobby: { bpm: 96, drums: false, lead: true, key: 0, volume: 0.55 },
  play: { bpm: 126, drums: true, lead: true, key: 2, volume: 0.5 },
  final: { bpm: 150, drums: true, lead: true, key: 5, volume: 0.6 },
  result: { bpm: 108, drums: true, lead: false, key: 0, volume: 0.45 },
};

const midi = (note: number) => 440 * Math.pow(2, (note - 69) / 12);

export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private sfx: GainNode | null = null;
  private music: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  /** Ausgang nach dem Kompressor – dort hängt auch die Ton-Spur der Fernsicht. */
  private out: AudioNode | null = null;
  private streamDest: MediaStreamAudioDestinationNode | null = null;
  /** Alle Töne an/aus (Taste L). */
  enabled = true;
  /** Musik an/aus am Display (Taste K); zusätzlich zur Lobby-Einstellung des VIP. */
  musicLocal = true;
  /** Lobby-Einstellung des VIP. */
  musicSetting = true;
  mood: MusicMood = 'off';
  private step = 0;
  private nextStepAt = 0;
  private timer = 0;
  /** Gegen Tonbrei: wann ein Effekt zuletzt lief. */
  private readonly lastPlayed = new Map<string, number>();

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY) ?? 'null') as { enabled?: boolean; music?: boolean } | null;
      if (saved) {
        this.enabled = saved.enabled !== false;
        this.musicLocal = saved.music !== false;
      }
    } catch {
      // ohne Speicher gelten die Standardwerte
    }
  }

  /** Ist der Ton freigeschaltet (nach der ersten Berührung)? */
  get unlocked(): boolean {
    return this.ctx !== null && this.ctx.state === 'running';
  }

  /** Muss bei einer Nutzer-Geste aufgerufen werden (Klick, Taste). */
  unlock(): void {
    if (!this.ensureContext() || !this.ctx) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    this.applyMusicVolume();
  }

  /**
   * Ton als Spur für die Fernsicht (WebRTC). Legt den Audio-Graphen bei Bedarf schon an; bis jemand am Display
   * eine Taste drückt oder klickt, bleibt er stumm (Regel der Browser) – danach hören die Zuschauer alles mit.
   */
  streamTrack(): MediaStreamTrack | null {
    if (!this.ensureContext() || !this.ctx || !this.out) return null;
    if (!this.streamDest) {
      this.streamDest = this.ctx.createMediaStreamDestination();
      this.out.connect(this.streamDest);
    }
    return this.streamDest.stream.getAudioTracks()[0] ?? null;
  }

  private ensureContext(): boolean {
    if (typeof AudioContext === 'undefined') return false;
    if (!this.ctx) {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.enabled ? 0.8 : 0;
      // Ein Kompressor hält acht gleichzeitige Explosionen im Rahmen.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -14;
      comp.ratio.value = 6;
      this.master.connect(comp).connect(ctx.destination);
      this.out = comp;
      this.sfx = ctx.createGain();
      this.sfx.gain.value = 0.9;
      this.sfx.connect(this.master);
      this.music = ctx.createGain();
      this.music.gain.value = 0;
      this.music.connect(this.master);
      const length = ctx.sampleRate;
      this.noiseBuffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this.timer = window.setInterval(() => this.schedule(), 25);
    }
    return true;
  }

  toggleEnabled(): boolean {
    this.enabled = !this.enabled;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.enabled ? 0.8 : 0, this.ctx.currentTime, 0.05);
    this.save();
    return this.enabled;
  }

  toggleMusic(): boolean {
    this.musicLocal = !this.musicLocal;
    this.applyMusicVolume();
    this.save();
    return this.musicLocal;
  }

  setMusicSetting(on: boolean): void {
    if (on === this.musicSetting) return;
    this.musicSetting = on;
    this.applyMusicVolume();
  }

  /** Musik-Stimmung wechseln: Lobby, Spiel, Schlussphase, Ergebnis. */
  setMood(mood: MusicMood): void {
    if (mood === this.mood) return;
    const wasOff = this.mood === 'off';
    this.mood = mood;
    if (wasOff && this.ctx) {
      this.step = 0;
      this.nextStepAt = this.ctx.currentTime + 0.1;
    }
    this.applyMusicVolume();
  }

  private applyMusicVolume(): void {
    if (!this.music || !this.ctx) return;
    const on = this.musicLocal && this.musicSetting && this.mood !== 'off';
    const volume = on ? MOODS[this.mood as Exclude<MusicMood, 'off'>].volume * 0.32 : 0;
    this.music.gain.setTargetAtTime(volume, this.ctx.currentTime, 0.4);
  }

  private save(): void {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify({ enabled: this.enabled, music: this.musicLocal }));
    } catch {
      // egal
    }
  }

  // ───────────────────────── Bausteine ─────────────────────────

  /** Darf der Effekt jetzt spielen? (höchstens alle `gap` Sekunden) */
  private ready(name: string, gap: number): boolean {
    if (!this.ctx || !this.enabled || this.ctx.state !== 'running') return false;
    const now = this.ctx.currentTime;
    if (now - (this.lastPlayed.get(name) ?? -Infinity) < gap) return false;
    this.lastPlayed.set(name, now);
    return true;
  }

  private tone(
    freq: number,
    duration: number,
    opts: { type?: Wave; volume?: number; slideTo?: number; attack?: number; at?: number; out?: AudioNode; detune?: number } = {},
  ): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + (opts.at ?? 0);
    const osc = ctx.createOscillator();
    osc.type = opts.type ?? 'square';
    osc.frequency.setValueAtTime(freq, t);
    if (opts.detune) osc.detune.value = opts.detune;
    if (opts.slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, opts.slideTo), t + duration);
    const gain = ctx.createGain();
    const volume = opts.volume ?? 0.2;
    const attack = opts.attack ?? 0.005;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(volume, t + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(opts.out ?? (this.sfx as GainNode));
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  private noise(
    duration: number,
    opts: { volume?: number; filter?: BiquadFilterType; freq?: number; freqTo?: number; q?: number; at?: number; out?: AudioNode; attack?: number } = {},
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.noiseBuffer) return;
    const t = ctx.currentTime + (opts.at ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = opts.filter ?? 'lowpass';
    filter.frequency.setValueAtTime(opts.freq ?? 2000, t);
    if (opts.freqTo) filter.frequency.exponentialRampToValueAtTime(opts.freqTo, t + duration);
    filter.Q.value = opts.q ?? 0.8;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(opts.volume ?? 0.3, t + (opts.attack ?? 0.004));
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter).connect(gain).connect(opts.out ?? (this.sfx as GainNode));
    src.start(t, Math.random() * 0.5);
    src.stop(t + duration + 0.02);
  }

  /** Kleine Melodie aus MIDI-Noten. */
  private jingle(notes: number[], step: number, type: Wave = 'square', volume = 0.16): void {
    notes.forEach((note, i) => {
      if (note > 0) this.tone(midi(note), step * 1.6, { type, volume, at: i * step });
    });
  }

  // ───────────────────────── Effekte ─────────────────────────

  /** Schlag: Klack + Luftzug, lauter mit mehr Kraft. */
  shot(power: number, boosted = false): void {
    if (!this.ready('shot', 0.04)) return;
    const p = Math.min(1.2, Math.max(0.15, power));
    this.tone(900, 0.06, { type: 'triangle', volume: 0.35 * p, slideTo: 300 });
    this.noise(0.05, { volume: 0.4 * p, filter: 'highpass', freq: 2500 });
    this.noise(0.35 * p, { volume: 0.12 * p, filter: 'bandpass', freq: 1200, freqTo: 400, at: 0.03 });
    if (boosted) this.noise(0.6, { volume: 0.3, filter: 'lowpass', freq: 600, freqTo: 120 });
  }

  bounce(speed: number): void {
    if (speed < 2.5 || !this.ready('bounce', 0.08)) return;
    const v = Math.min(1, speed / 25);
    this.tone(220 + v * 120, 0.07, { type: 'sine', volume: 0.12 * v + 0.03, slideTo: 120 });
  }

  lipOut(): void {
    if (!this.ready('lipOut', 0.2)) return;
    this.tone(1400, 0.05, { type: 'triangle', volume: 0.2 });
    this.tone(700, 0.25, { type: 'sine', volume: 0.15, slideTo: 300, at: 0.05 });
  }

  holeIn(first: boolean): void {
    if (!this.ready('holeIn', 0.1)) return;
    this.tone(1200, 0.05, { type: 'triangle', volume: 0.25 });
    this.tone(900, 0.06, { type: 'triangle', volume: 0.2, at: 0.06 });
    this.jingle(first ? [72, 76, 79, 84, 0, 84] : [72, 76, 79], 0.09, 'square', 0.13);
  }

  countdown(final = false): void {
    if (!this.ready('countdown', 0.3)) return;
    this.tone(final ? 988 : 660, 0.16, { type: 'square', volume: 0.16 });
  }

  /** "Los!" – Starthupe. */
  go(): void {
    if (!this.ready('go', 0.5)) return;
    this.tone(523, 0.6, { type: 'sawtooth', volume: 0.14, attack: 0.02 });
    this.tone(659, 0.6, { type: 'sawtooth', volume: 0.1, attack: 0.02 });
    this.tone(784, 0.6, { type: 'square', volume: 0.08, attack: 0.02 });
  }

  /** Schlussphase beginnt: Alarm. */
  alarm(): void {
    if (!this.ready('alarm', 1)) return;
    for (let i = 0; i < 3; i++) this.tone(880, 0.18, { type: 'square', volume: 0.13, slideTo: 1320, at: i * 0.24 });
  }

  /** Treffer: dumpfer Schlag; `stunned` = mit Sterne-Klingeln. */
  hit(stunned: boolean): void {
    if (!this.ready('hit', 0.05)) return;
    this.tone(160, 0.18, { type: 'square', volume: 0.25, slideTo: 60 });
    this.noise(0.1, { volume: 0.25, filter: 'lowpass', freq: 1200 });
    if (stunned) for (let i = 0; i < 3; i++) this.tone(1800 + i * 300, 0.12, { type: 'sine', volume: 0.06, at: 0.08 + i * 0.07 });
  }

  /** Knockout: Pfeife, die je nach Stufe länger und höher davonfliegt ("Fiiiuuu"). */
  koFly(level: number): void {
    if (!this.ready('koFly', 0.08)) return;
    const length = 0.35 + level * 0.3;
    this.tone(500, length * 0.45, { type: 'sine', volume: 0.12, slideTo: 1500 + level * 250, attack: 0.02 });
    this.tone(1500 + level * 250, length * 0.55, { type: 'sine', volume: 0.1, slideTo: 380, at: length * 0.45 });
  }

  /** Knockout: gegen eine Wand geknallt ("Bonk"). */
  koBonk(speed: number): void {
    if (!this.ready('koBonk', 0.1)) return;
    const v = Math.min(1, speed / 20);
    this.tone(330, 0.09, { type: 'square', volume: 0.12 + v * 0.12, slideTo: 140 });
    this.tone(990, 0.05, { type: 'triangle', volume: 0.08, at: 0.02 });
  }

  /** Knockout: Aufschlag – Plumps, beim Aufhüpfen dazu ein Boing. */
  koLand(speed: number, bounce: boolean): void {
    if (!this.ready('koLand', 0.06)) return;
    const v = Math.min(1, speed / 20);
    this.tone(110, 0.22, { type: 'sine', volume: 0.2 + v * 0.2, slideTo: 45 });
    this.noise(0.18, { volume: 0.1 + v * 0.15, filter: 'lowpass', freq: 700 });
    if (bounce) this.tone(180, 0.35, { type: 'triangle', volume: 0.14, slideTo: 620, at: 0.04 });
  }

  /** Abgewehrt (Käseglocke): Glocke. */
  block(): void {
    if (!this.ready('block', 0.08)) return;
    this.tone(1250, 0.5, { type: 'sine', volume: 0.2 });
    this.tone(1875, 0.4, { type: 'sine', volume: 0.08 });
  }

  /** Schlägerschwung. */
  swing(): void {
    if (!this.ready('swing', 0.06)) return;
    this.noise(0.18, { volume: 0.15, filter: 'bandpass', freq: 600, freqTo: 2400, q: 2 });
  }

  /** Hechtsprung. */
  dive(): void {
    if (!this.ready('dive', 0.08)) return;
    this.noise(0.22, { volume: 0.12, filter: 'bandpass', freq: 1800, freqTo: 500, q: 1.5 });
  }

  /** Kurs-Vorschau: Windrauschen beim Abheben der Kamera und ein kleiner Fanfaren-Dreiklang. */
  whoosh(): void {
    if (!this.ready('whoosh', 1)) return;
    this.noise(1.2, { volume: 0.1, filter: 'bandpass', freq: 400, freqTo: 1600, q: 0.8 });
    [523, 659, 784].forEach((f, i) => this.tone(f, 0.22, { type: 'triangle', volume: 0.07, at: 0.25 + i * 0.12 }));
  }

  jump(): void {
    if (!this.ready('jump', 0.08)) return;
    this.tone(330, 0.14, { type: 'square', volume: 0.06, slideTo: 660 });
  }

  /** Sprungpilz: gummiges Boing (der Ball klingt höher und leiser). */
  boing(ball = false): void {
    if (!this.ready(ball ? 'boingBall' : 'boing', 0.08)) return;
    const f = ball ? 300 : 150;
    this.tone(f, 0.32, { type: 'sine', volume: ball ? 0.12 : 0.22, slideTo: f * 3.2 });
    this.tone(f * 1.5, 0.18, { type: 'triangle', volume: ball ? 0.05 : 0.08, slideTo: f * 4, at: 0.03 });
  }

  pickup(): void {
    if (!this.ready('pickup', 0.05)) return;
    this.jingle([76, 79, 84], 0.05, 'square', 0.12);
  }

  /** Item eingesetzt – Grundton je Kategorie. */
  itemUse(category: string): void {
    if (!this.ready('item', 0.04)) return;
    const base = category === 'angriff' ? 330 : category === 'schutz' ? 523 : category === 'bewegung' ? 440 : 392;
    this.tone(base, 0.12, { type: 'triangle', volume: 0.15, slideTo: base * 1.5 });
  }

  /** Korkenknaller, Adlerauge: Knall. */
  gunshot(big = false): void {
    if (!this.ready('gun', 0.03)) return;
    this.noise(big ? 0.5 : 0.2, { volume: big ? 0.55 : 0.45, filter: 'lowpass', freq: 4000, freqTo: 300 });
    this.tone(big ? 90 : 140, 0.15, { type: 'square', volume: 0.2, slideTo: 40 });
  }

  /** Item-Box platzt: heller Plopp mit Glitzern. */
  boxPop(): void {
    if (!this.ready('boxPop', 0.04)) return;
    this.tone(520, 0.12, { type: 'square', volume: 0.12, slideTo: 1100 });
    this.noise(0.08, { volume: 0.18, filter: 'highpass', freq: 3000 });
    for (let i = 0; i < 3; i++) this.tone(1600 + i * 420, 0.08, { type: 'sine', volume: 0.06, at: 0.05 + i * 0.04 });
  }

  /** Item-Roulette: Klicken, das langsamer wird, bis das Item feststeht. */
  roulette(seconds: number): void {
    if (!this.ready('roulette', 0.2)) return;
    let t = 0;
    let gap = 0.05;
    for (let i = 0; t < seconds - 0.05 && i < 30; i++) {
      this.tone(i % 2 ? 990 : 1320, 0.03, { type: 'square', volume: 0.05, at: t });
      t += gap;
      gap *= 1.13;
    }
  }

  /** Donnerbüchse: voller, tiefer Knall mit Druckwelle, danach das Nachladen (klick-klack). */
  shotgun(): void {
    if (!this.ready('shotgun', 0.05)) return;
    this.tone(70, 0.35, { type: 'sine', volume: 0.5, slideTo: 32 });
    this.tone(150, 0.12, { type: 'square', volume: 0.22, slideTo: 50 });
    this.noise(0.08, { volume: 0.6, filter: 'highpass', freq: 1800 });
    this.noise(0.6, { volume: 0.5, filter: 'lowpass', freq: 2600, freqTo: 140 });
    this.noise(0.04, { volume: 0.18, filter: 'bandpass', freq: 3200, q: 4, at: 0.32 });
    this.noise(0.05, { volume: 0.22, filter: 'bandpass', freq: 2200, q: 4, at: 0.42 });
  }

  /** Adlerauge: peitschender Knall mit langem Echo. */
  sniper(): void {
    if (!this.ready('sniper', 0.05)) return;
    this.noise(0.06, { volume: 0.7, filter: 'highpass', freq: 3000 });
    this.tone(1200, 0.08, { type: 'square', volume: 0.15, slideTo: 200 });
    this.noise(0.9, { volume: 0.32, filter: 'lowpass', freq: 1400, freqTo: 90 });
    for (let i = 1; i <= 3; i++) this.noise(0.3, { volume: 0.12 / i, filter: 'bandpass', freq: 700, q: 1.2, at: 0.18 * i });
  }

  /** Zielfernrohr: anlegen (Zoom-Surren) und geladen (heller Ping). */
  scopeIn(): void {
    if (!this.ready('scopeIn', 0.1)) return;
    this.tone(260, 0.25, { type: 'triangle', volume: 0.07, slideTo: 620, attack: 0.03 });
  }

  scopeReady(): void {
    if (!this.ready('scopeReady', 0.1)) return;
    this.tone(1760, 0.12, { type: 'sine', volume: 0.1 });
    this.tone(2640, 0.18, { type: 'sine', volume: 0.06, at: 0.05 });
  }

  /** Zielfernrohr zu früh losgelassen: trockenes Klicken. */
  scopeCancel(): void {
    if (!this.ready('scopeCancel', 0.1)) return;
    this.noise(0.03, { volume: 0.2, filter: 'bandpass', freq: 2500, q: 5 });
    this.tone(300, 0.08, { type: 'square', volume: 0.05, slideTo: 180, at: 0.03 });
  }

  /** Jemand ist im Laser eines Zielfernrohrs: kurzes Piepen. */
  laserWarn(): void {
    if (!this.ready('laserWarn', 0.5)) return;
    this.tone(1320, 0.07, { type: 'square', volume: 0.06 });
    this.tone(1320, 0.07, { type: 'square', volume: 0.06, at: 0.12 });
  }

  /** Explosion (Luftschlag, Knallrohr). */
  boom(size = 1): void {
    if (!this.ready('boom', 0.06)) return;
    this.noise(0.9 * size, { volume: 0.6, filter: 'lowpass', freq: 1800, freqTo: 80 });
    this.tone(70, 0.6 * size, { type: 'sine', volume: 0.45, slideTo: 30 });
  }

  /** Luftschlag angekündigt: fallendes Pfeifen. */
  incoming(seconds: number): void {
    if (!this.ready('incoming', 0.3)) return;
    this.tone(1800, seconds, { type: 'sine', volume: 0.08, slideTo: 500, attack: 0.3 });
  }

  thunder(): void {
    if (!this.ready('thunder', 0.15)) return;
    this.noise(0.08, { volume: 0.5, filter: 'highpass', freq: 3000 });
    this.noise(1.4, { volume: 0.4, filter: 'lowpass', freq: 600, freqTo: 60, at: 0.05, attack: 0.05 });
  }

  flash(): void {
    if (!this.ready('flash', 0.1)) return;
    this.tone(3000, 0.4, { type: 'sine', volume: 0.07, slideTo: 6000, attack: 0.2 });
    this.noise(0.06, { volume: 0.35, filter: 'highpass', freq: 4000, at: 0.35 });
  }

  splash(): void {
    if (!this.ready('splash', 0.1)) return;
    this.noise(0.6, { volume: 0.35, filter: 'bandpass', freq: 900, freqTo: 300, q: 0.7 });
    this.tone(500, 0.2, { type: 'sine', volume: 0.08, slideTo: 1200, at: 0.05 });
  }

  /** Abgrund oder Aus. */
  fall(): void {
    if (!this.ready('fall', 0.1)) return;
    this.tone(700, 0.7, { type: 'triangle', volume: 0.14, slideTo: 120 });
  }

  checkpoint(): void {
    if (!this.ready('checkpoint', 0.1)) return;
    this.jingle([79, 84], 0.07, 'triangle', 0.14);
  }

  respawn(): void {
    if (!this.ready('respawn', 0.1)) return;
    this.tone(300, 0.25, { type: 'sine', volume: 0.12, slideTo: 900 });
  }

  /** Golfcart erscheint: Hupe. */
  cartHorn(): void {
    if (!this.ready('cart', 0.25)) return;
    this.tone(392, 0.12, { type: 'square', volume: 0.12 });
    this.tone(392, 0.2, { type: 'square', volume: 0.12, at: 0.16 });
  }

  /** Riese: tiefes Wachsen. */
  grow(): void {
    if (!this.ready('grow', 0.2)) return;
    this.tone(110, 0.8, { type: 'sawtooth', volume: 0.12, slideTo: 55 });
    this.tone(220, 0.8, { type: 'square', volume: 0.05, slideTo: 110 });
  }

  /** Nebelkerze: Zischen. */
  smoke(): void {
    if (!this.ready('smoke', 0.15)) return;
    this.noise(0.9, { volume: 0.18, filter: 'highpass', freq: 1500, freqTo: 4000, attack: 0.05 });
  }

  /** Düsen-Driver, Raketen-Start. */
  rocket(): void {
    if (!this.ready('rocket', 0.1)) return;
    this.noise(0.7, { volume: 0.22, filter: 'bandpass', freq: 400, freqTo: 1800, q: 1 });
  }

  /** Schubser des Riesen. */
  shove(): void {
    if (!this.ready('shove', 0.1)) return;
    this.tone(200, 0.12, { type: 'square', volume: 0.12, slideTo: 400 });
  }

  emote(): void {
    if (!this.ready('emote', 0.08)) return;
    this.tone(880, 0.06, { type: 'sine', volume: 0.1, slideTo: 1320 });
  }

  /** Lobby: jemand kommt dazu, jemand ist bereit. */
  join(): void {
    if (!this.ready('join', 0.1)) return;
    this.jingle([72, 79], 0.06, 'triangle', 0.12);
  }

  readyBlip(): void {
    if (!this.ready('ready', 0.05)) return;
    this.tone(1046, 0.08, { type: 'triangle', volume: 0.12 });
  }

  /** Ende eines Lochs. */
  fanfare(): void {
    if (!this.ready('fanfare', 0.5)) return;
    this.jingle([67, 72, 76, 79, 0, 76, 79], 0.1, 'square', 0.12);
  }

  /** Sieger des Matches. */
  victory(): void {
    if (!this.ready('victory', 1)) return;
    this.jingle([72, 72, 72, 72, 0, 68, 0, 70, 0, 72, 0, 70, 72], 0.11, 'square', 0.13);
    this.jingle([60, 0, 0, 0, 0, 56, 0, 58, 0, 60, 0, 58, 60], 0.11, 'triangle', 0.12);
  }

  // ───────────────────────── Musik ─────────────────────────

  /** Plant die nächsten Achtel im Voraus (robust gegen ruckelnde Bilder). */
  private schedule(): void {
    const ctx = this.ctx;
    if (!ctx || this.mood === 'off' || ctx.state !== 'running' || !this.music) return;
    const mood = MOODS[this.mood];
    const eighth = 60 / mood.bpm / 2;
    if (this.nextStepAt < ctx.currentTime - 0.2) this.nextStepAt = ctx.currentTime + 0.05;
    while (this.nextStepAt < ctx.currentTime + 0.12) {
      this.playStep(mood, this.step, this.nextStepAt - ctx.currentTime, eighth);
      this.step = (this.step + 1) % (8 * CHORDS.length * 2);
      this.nextStepAt += eighth;
    }
  }

  private playStep(mood: MoodDef, step: number, at: number, eighth: number): void {
    const out = this.music as GainNode;
    const bar = Math.floor(step / 8) % CHORDS.length;
    const beat = step % 8;
    const chord = CHORDS[bar];
    const root = 48 + mood.key;
    // Bass: Grundton auf jeder Achtel, Oktavsprung auf der Zwei und Vier.
    const bassNote = root - 12 + chord[0] + (beat % 4 === 2 ? 12 : 0);
    this.tone(midi(bassNote), eighth * 0.9, { type: 'triangle', volume: 0.32, at, out });
    // Akkord-Stabs auf den Offbeats.
    if (beat % 2 === 1) {
      for (const n of chord) this.tone(midi(root + 12 + n), eighth * 0.6, { type: 'square', volume: 0.035, at, out });
    }
    if (mood.lead) {
      const phrase = LEAD[(bar + Math.floor(step / 32)) % LEAD.length];
      const degree = phrase[beat];
      if (degree >= 0) this.tone(midi(root + 24 + chord[degree % chord.length]), eighth * 1.3, { type: 'square', volume: 0.05, at, out, detune: 6 });
    }
    if (mood.drums) {
      if (beat % 4 === 0) {
        // Kick
        this.tone(140, 0.16, { type: 'sine', volume: 0.5, slideTo: 45, at, out });
      }
      if (beat % 4 === 2) this.noise(0.12, { volume: 0.18, filter: 'bandpass', freq: 1800, at, out });
      this.noise(0.03, { volume: beat % 2 === 1 ? 0.07 : 0.04, filter: 'highpass', freq: 7000, at, out });
    }
  }

  dispose(): void {
    window.clearInterval(this.timer);
    void this.ctx?.close();
    this.ctx = null;
  }
}
