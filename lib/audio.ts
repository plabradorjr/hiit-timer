// Voice cues: short clips in public/voice, made by scripts/make-voice.mjs. They're decoded when the page
// loads and played through Web Audio, so each one starts right on the switch.

export const CLIPS = ["warmup", "ready", "sprint", "rest", "three", "two", "one", "done"] as const;
export type Clip = (typeof CLIPS)[number];

let ctx: AudioContext | null = null;
/** The context that plays the clips. Made on the first cue, which comes from a tap, so browsers let it start. */
function ac() {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    ctx = new Ctor();
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

const buffers = new Map<Clip, AudioBuffer>();
let loading: Promise<void> | null = null;

/** Fetch and decode every clip, once. Decodes offline, so it needs no tap and wakes no audio. */
export function loadVoice(): Promise<void> {
  if (typeof window === "undefined" || typeof OfflineAudioContext === "undefined") return Promise.resolve();
  loading ??= (async () => {
    const decoder = new OfflineAudioContext(1, 1, 48_000);
    await Promise.all(
      CLIPS.map(async (c) => {
        const res = await fetch(`/voice/${c}.mp3`);
        if (res.ok) buffers.set(c, await decoder.decodeAudioData(await res.arrayBuffer()));
      }),
    ).catch(() => {});
  })();
  return loading;
}

let talking: AudioBufferSourceNode | null = null;

/** Say a cue. A new one cuts off any that's still talking, so quick skips don't pile up. */
export function say(c: Clip) {
  const a = ac();
  if (!a) return;
  const b = buffers.get(c);
  // Tapped before the clips finished loading: say it as soon as they're in.
  if (!b) {
    void loadVoice().then(() => buffers.has(c) && say(c));
    return;
  }
  talking?.stop();
  const s = a.createBufferSource();
  s.buffer = b;
  s.connect(a.destination);
  s.start();
  talking = s;
}
