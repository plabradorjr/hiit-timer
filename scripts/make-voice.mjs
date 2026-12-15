// Makes the voice cues in public/voice with OpenAI text-to-speech, then trims and levels them with ffmpeg.
//
//   OPENAI_API_KEY=sk-... node scripts/make-voice.mjs
//
// Optional: VOICE (default sage), MODEL (default gpt-4o-mini-tts-2025-12-15), OUT (default public/voice),
// PITCH=1.06 to raise the pitch 6% (it shifts the voice's timbre too, so keep it small),
// ONLY=sprint,rest to remake some clips. Needs ffmpeg. The app only plays the files; it never calls OpenAI.

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The file names match CLIPS in lib/audio.ts.
const LINES = {
  warmup: "Begin warm up!", // two words, so "up" gets its own stress ("warm-up" came out as "war-mak")
  ready: "Get ready!",
  sprint: "Sprint!",
  rest: "Rest!",
  three: "Three!",
  two: "Two!",
  one: "One!",
  done: "Done! You crushed it!",
};

// A low, warm, husky delivery: general vocal qualities, not any particular person's voice.
const INSTRUCTIONS = `Voice: a grown woman with a low, warm, slightly husky and smoky voice, smooth and relaxed.
Tone: cool, calm confidence; quietly encouraging, like a coach who knows you've got this, with a hint of a smile.
Delivery: unhurried but crisp. Short, firm cues with weight, never shouted, never drawn out, no pauses inside a cue.`;

// The count plays once a second, so each number has to finish well inside one.
const MAX_SECONDS = { three: 0.8, two: 0.8, one: 0.8 };
// Clips that are more than one phrase. They keep every phrase; the rest stop at their first long pause.
const PHRASES = new Set(["done"]);

const key = process.env.OPENAI_API_KEY?.trim();
if (!key) {
  console.error("Set OPENAI_API_KEY first.");
  process.exit(1);
}
const voice = process.env.VOICE ?? "sage";
const model = process.env.MODEL ?? "gpt-4o-mini-tts-2025-12-15";
const out = process.env.OUT ?? "public/voice";
const only = process.env.ONLY?.split(",");
const pitch = Number(process.env.PITCH ?? 1);

/** Runs ffmpeg and returns its log, where filters like volumedetect and silencedetect write what they measured. */
const ffmpeg = (...args) => {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-y", ...args], { encoding: "utf8" });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.stderr.slice(-400)}`);
  return r.stderr;
};
const probe = (file) =>
  Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]).toString());

mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "voice-"));

try {
  for (const [name, text] of Object.entries(LINES)) {
    if (only && !only.includes(name)) continue;

    const res = await fetch("https://api.openai.com/v1/audio/speech", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model, voice, input: text, instructions: INSTRUCTIONS, response_format: "wav" }),
    });
    if (!res.ok) throw new Error(`${name}: OpenAI answered ${res.status}: ${await res.text()}`);
    const raw = join(tmp, `${name}.wav`);
    writeFileSync(raw, Buffer.from(await res.arrayBuffer()));

    // Quiet voices are just as clear as loud ones, so "silence" is measured down from this clip's own peak.
    const peakOf = (file) => Number(/max_volume: (-?[\d.]+) dB/.exec(ffmpeg("-i", file, "-af", "volumedetect", "-f", "null", "-"))?.[1]);
    const rawPeak = peakOf(raw);
    if (Number.isNaN(rawPeak)) throw new Error(`${name}: couldn't measure its volume`);
    const below = (db) => `${(rawPeak - db).toFixed(1)}dB`;

    // Trim the silence at both ends (forwards, then backwards), leaving a little room after the last word
    // so a final consonant (the p in "up") isn't clipped.
    const trimmed = join(tmp, `${name}-trimmed.wav`);
    const trim = (keep) => `silenceremove=start_periods=1:start_threshold=${below(40)}:start_silence=${keep}`;
    ffmpeg("-i", raw, "-af", `${trim(0.02)},areverse,${trim(0.08)},areverse`, trimmed);

    // The voice sometimes adds a breath or a laugh after a pause, so a cue ends at its first long pause
    // (over 0.7s; pauses inside a phrase run about 0.2s). A clip of several phrases keeps them all, its pauses cut to 0.25s.
    const tidied = join(tmp, `${name}-tidied.wav`);
    if (PHRASES.has(name)) {
      ffmpeg("-i", trimmed, "-af", `silenceremove=stop_periods=-1:stop_duration=0.25:stop_threshold=${below(28)}:stop_silence=0.25`, tidied);
    } else {
      const log = ffmpeg("-i", trimmed, "-af", `silencedetect=noise=${below(28)}:d=0.7`, "-f", "null", "-");
      const pause = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1])).find((t) => t > 0.1);
      ffmpeg("-i", trimmed, ...(pause ? ["-t", (pause + 0.1).toFixed(3)] : []), tidied);
    }

    // Speed up a count that runs long, then raise every clip to the same peak so none is quieter than the rest.
    const length = probe(tidied);
    const tempo = MAX_SECONDS[name] && length > MAX_SECONDS[name] ? Math.min(1.5, length / MAX_SECONDS[name]) : 1;
    const peak = peakOf(tidied);
    // Pitch: change the playback speed (faster is higher), then stretch it back to its length.
    const raise = pitch !== 1 ? `aresample=44100,asetrate=${Math.round(44100 * pitch)},aresample=44100,atempo=${(1 / pitch).toFixed(4)}` : null;
    const filters = [raise, tempo > 1 ? `atempo=${tempo.toFixed(3)}` : null, `volume=${(-1 - peak).toFixed(1)}dB`, "afade=t=in:d=0.005", "areverse,afade=t=in:d=0.06,areverse"];
    const file = join(out, `${name}.mp3`);
    ffmpeg("-i", tidied, "-af", filters.filter(Boolean).join(","), "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "96k", file);

    console.log(`${name.padEnd(7)} ${probe(file).toFixed(2)}s, peak ${peak.toFixed(1)} dB → -1 dB${tempo > 1 ? `, sped up ×${tempo.toFixed(2)}` : ""}  "${text}"`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
