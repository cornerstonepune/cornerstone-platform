"use client";

// Speech to text takes at most 30 seconds of sound a call (Sarvam's REST endpoint: "Audio duration exceeds the maximum limit of 30 seconds";
// ADR 0277). So the browser cuts any recording into pieces of 20 to 28 seconds, each cut at the quietest moment in that span so no word
// is split, and each piece goes to speech to text on its own: a few seconds of a long talk, or a whole voice note. The pieces are WAV,
// 16 kHz mono (32 KB a second, under 1 MB a piece). Nothing here is stored: the pieces live in memory until their words come back.
//
// Two ways in: `piecesOf` cuts a finished recording or an uploaded file (decoded by the browser itself, any format it plays), and
// `LiveWords` cuts the microphone as it records, so a 40-minute 1:1 has its words almost as soon as it ends.

export const RATE = 16000;
const LEAST = 20 * RATE;
const MOST = 28 * RATE;
const STEP = RATE / 10; // the quiet is looked for in 100 ms windows

/** A WAV file of 16-bit mono samples. */
export function wav(samples: Float32Array, rate = RATE): Blob {
  const out = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const text = (at: number, s: string) => [...s].forEach((ch, i) => out.setUint8(at + i, ch.charCodeAt(0)));
  text(0, "RIFF");
  out.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  out.setUint32(16, 16, true);
  out.setUint16(20, 1, true);
  out.setUint16(22, 1, true);
  out.setUint32(24, rate, true);
  out.setUint32(28, rate * 2, true);
  out.setUint16(32, 2, true);
  out.setUint16(34, 16, true);
  text(36, "data");
  out.setUint32(40, samples.length * 2, true);
  samples.forEach((v, i) => out.setInt16(44 + i * 2, Math.max(-1, Math.min(1, v)) * 0x7fff, true));
  return new Blob([out.buffer], { type: "audio/wav" });
}

/** Where to end the first piece of `s`: all of it when it is short, else the quietest 100 ms between 20 and 28 seconds. */
export function cutAt(s: Float32Array): number {
  if (s.length <= MOST) return s.length;
  let best = MOST;
  let quiet = Infinity;
  for (let at = LEAST; at + STEP <= MOST; at += STEP) {
    let sum = 0;
    for (let i = at; i < at + STEP; i++) sum += s[i] * s[i];
    if (sum <= quiet) [quiet, best] = [sum, at + STEP / 2]; // the latest of equally quiet moments: fewer, longer pieces
  }
  return best;
}

/** Every piece of `s`, in order, cut at the quiet. */
export function cutAll(s: Float32Array): Float32Array[] {
  const out: Float32Array[] = [];
  let rest = s;
  while (rest.length) {
    const at = cutAt(rest);
    out.push(rest.subarray(0, at));
    rest = rest.subarray(at);
  }
  return out;
}

/** `s` at `from` Hz brought to 16 kHz (each output sample the mean of the input samples it covers). */
export function down(s: Float32Array, from: number): Float32Array {
  if (from === RATE) return s;
  const ratio = from / RATE;
  const out = new Float32Array(Math.floor(s.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const a = Math.floor(i * ratio);
    const b = Math.max(a + 1, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = a; j < b; j++) sum += s[j];
    out[i] = sum / (b - a);
  }
  return out;
}

/** A finished recording or an uploaded file as WAV pieces of at most 28 seconds. Throws when the browser cannot play it. */
export async function piecesOf(file: Blob): Promise<Blob[]> {
  const Ctx = window.OfflineAudioContext ?? (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  const ctx = new Ctx(1, 1, RATE); // decoded straight to 16 kHz, so an hour is ~230 MB at most, not 700
  const sound = await ctx.decodeAudioData(await file.arrayBuffer());
  const mono = new Float32Array(sound.length);
  for (let c = 0; c < sound.numberOfChannels; c++) {
    const ch = sound.getChannelData(c);
    for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / sound.numberOfChannels;
  }
  return cutAll(down(mono, sound.sampleRate)).map((p) => wav(p));
}

/** Each piece to speech to text in order, two at a time; the words joined. `told(done, of)` after each. A piece that gets no words is
 *  counted in `missed`, never a stop: the rest of a talk still comes back. */
export async function wordsOf(pieces: Blob[], hear: (f: FormData) => Promise<{ ok: boolean; words: string }>, told?: (done: number, of: number) => void): Promise<{ words: string; missed: number }> {
  const got: string[] = new Array(pieces.length).fill("");
  let next = 0;
  let done = 0;
  let missed = 0;
  async function worker() {
    while (next < pieces.length) {
      const i = next++;
      const form = new FormData();
      form.set("file", new File([pieces[i]], `piece-${i + 1}.wav`, { type: "audio/wav" }));
      const r = await hear(form).catch(() => ({ ok: false, words: "" }));
      got[i] = r.words.trim();
      if (!got[i]) missed++;
      told?.(++done, pieces.length);
    }
  }
  await Promise.all([worker(), worker()]);
  return { words: got.filter(Boolean).join(" "), missed };
}

/** The microphone, cut into pieces as it records: `onPiece` gets each WAV piece as soon as it is cut (and the last at `stop`). */
export class LiveWords {
  private ctx: AudioContext | null = null;
  private mic: MediaStream | null = null;
  private node: ScriptProcessorNode | null = null;
  private held: Float32Array[] = [];
  private count = 0;
  private lock: { release: () => Promise<void> } | null = null;

  constructor(private onPiece: (piece: Blob) => void) {}

  /** Asks for the microphone and starts; throws in words when it cannot. Keeps the screen awake where the browser allows it, since a
   *  phone that sleeps stops the microphone. */
  async start(): Promise<void> {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("This browser cannot record. Paste the words instead.");
    try {
      this.mic = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch {
      throw new Error("Allow the microphone to record the talk.");
    }
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new Ctx();
    const from = this.ctx.sampleRate;
    const source = this.ctx.createMediaStreamSource(this.mic);
    this.node = this.ctx.createScriptProcessor(4096, 1, 1);
    this.node.onaudioprocess = (e) => {
      const s = down(new Float32Array(e.inputBuffer.getChannelData(0)), from);
      this.held.push(s);
      this.count += s.length;
      if (this.count >= MOST) this.cut(false);
    };
    source.connect(this.node);
    this.node.connect(this.ctx.destination); // a ScriptProcessor runs only while connected; it writes silence
    try {
      this.lock = (await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen")) ?? null;
    } catch {
      this.lock = null;
    }
  }

  private cut(all: boolean) {
    const s = new Float32Array(this.count);
    let at = 0;
    for (const h of this.held) {
      s.set(h, at);
      at += h.length;
    }
    const end = all ? s.length : cutAt(s);
    if (end > RATE / 2) this.onPiece(wav(s.subarray(0, end)));
    const rest = s.slice(end);
    this.held = rest.length ? [rest] : [];
    this.count = rest.length;
  }

  /** Stops, lets the microphone go, and sends the last piece. */
  stop(): void {
    if (this.node) this.node.onaudioprocess = null;
    this.node?.disconnect();
    this.mic?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    void this.lock?.release().catch(() => undefined);
    if (this.count) this.cut(true);
    this.node = null;
    this.mic = null;
    this.ctx = null;
    this.lock = null;
  }

  /** Stops and throws the rest away. */
  cancel(): void {
    this.held = [];
    this.count = 0;
    this.stop();
  }
}
