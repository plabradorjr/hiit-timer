// Makes the voice cues in public/voice with OpenAI text-to-speech, then trims and levels them with ffmpeg.
//
//   OPENAI_API_KEY=sk-... node scripts/make-voice.mjs
//
// Optional: VOICE (default coral), MODEL (default gpt-4o-mini-tts-2025-12-15), OUT (default public/voice),
// ONLY=sprint,rest to remake some clips. Needs ffmpeg. The app only plays the files; it never calls OpenAI.

import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// The file names match CLIPS in lib/audio.ts.
const LINES = {
  warmup: "Begin warm-up!",
  ready: "Get ready!",
  sprint: "Sprint!",
  rest: "Rest!",
  three: "Three!",
  two: "Two!",
  one: "One!",
  done: "Done! You crushed it!",
};

const INSTRUCTIONS = `Affect: a bubbly, peppy, super high-energy young woman coaching a packed HIIT class, like a hyped-up spin instructor.
Tone: excited, enthusiastic and encouraging, a little playful, with a big smile in the voice.
Delivery: loud, punchy and quick, like calling out a cue over pumping music. One short burst, no pauses, no drawn-out words.`;

// The count plays once a second, so each number has to finish well inside one.
const MAX_SECONDS = { three: 0.8, two: 0.8, one: 0.8 };
// Clips that are more than one phrase. They keep every phrase; the rest stop at their first long pause.
const PHRASES = new Set(["done"]);

const key = process.env.OPENAI_API_KEY?.trim();
if (!key) {
  console.error("Set OPENAI_API_KEY first.");
  process.exit(1);
}
const voice = process.env.VOICE ?? "coral";
const model = process.env.MODEL ?? "gpt-4o-mini-tts-2025-12-15";
const out = process.env.OUT ?? "public/voice";
const only = process.env.ONLY?.split(",");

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

    // Trim the silence at both ends (forwards, then backwards).
    const trimmed = join(tmp, `${name}-trimmed.wav`);
    const trim = "silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.02";
    ffmpeg("-i", raw, "-af", `${trim},areverse,${trim},areverse`, trimmed);

    // The energetic delivery sometimes adds a breath or a laugh after a pause, so a cue ends at its first pause
    // over 0.4s. A clip of several phrases keeps them all, with its pauses shortened to 0.25s.
    const tidied = join(tmp, `${name}-tidied.wav`);
    if (PHRASES.has(name)) {
      ffmpeg("-i", trimmed, "-af", "silenceremove=stop_periods=-1:stop_duration=0.25:stop_threshold=-35dB:stop_silence=0.25", tidied);
    } else {
      const log = ffmpeg("-i", trimmed, "-af", "silencedetect=noise=-35dB:d=0.4", "-f", "null", "-");
      const pause = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => Number(m[1])).find((t) => t > 0.1);
      ffmpeg("-i", trimmed, ...(pause ? ["-t", (pause + 0.05).toFixed(3)] : []), tidied);
    }

    // Speed up a count that runs long, then raise every clip to the same peak so none is quieter than the rest.
    const length = probe(tidied);
    const tempo = MAX_SECONDS[name] && length > MAX_SECONDS[name] ? Math.min(1.5, length / MAX_SECONDS[name]) : 1;
    const peak = Number(/max_volume: (-?[\d.]+) dB/.exec(ffmpeg("-i", tidied, "-af", "volumedetect", "-f", "null", "-"))?.[1]);
    if (Number.isNaN(peak)) throw new Error(`${name}: couldn't measure its volume`);
    const filters = [tempo > 1 ? `atempo=${tempo.toFixed(3)}` : null, `volume=${(-1 - peak).toFixed(1)}dB`, "afade=t=in:d=0.005", "areverse,afade=t=in:d=0.02,areverse"];
    const file = join(out, `${name}.mp3`);
    ffmpeg("-i", tidied, "-af", filters.filter(Boolean).join(","), "-ac", "1", "-ar", "44100", "-c:a", "libmp3lame", "-b:a", "96k", file);

    console.log(`${name.padEnd(7)} ${probe(file).toFixed(2)}s, peak ${peak.toFixed(1)} dB → -1 dB${tempo > 1 ? `, sped up ×${tempo.toFixed(2)}` : ""}  "${text}"`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
