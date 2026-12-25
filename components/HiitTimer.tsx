"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { loadVoice, say, type Clip } from "@/lib/audio";

/* ------------------------------------------------------------------ */
/*  HIIT Timer: 8 × (30s sprint + 30s rest), readable mid-sprint.      */
/*  Sprint = the whole screen goes red. Rest = dark with green digits. */
/* ------------------------------------------------------------------ */

const WORK_S = 30;
const REST_S = 30;
const ROUNDS = 8;
const READY_MS = 5000;
const WARMUPS = [0, 5, 10]; // minutes

type Kind = "warmup" | "ready" | "work" | "rest";
type Phase = { kind: Kind; ms: number; round?: number };
/** endsAt is null while paused; remaining is then what's left of the current phase. */
type Run = { phases: Phase[]; idx: number; endsAt: number | null; remaining: number };

const LABEL: Record<Kind, string> = { warmup: "Warm up", ready: "Get ready", work: "Sprint", rest: "Rest" };

function buildPhases(warmupMin: number): Phase[] {
  const out: Phase[] = [];
  if (warmupMin) out.push({ kind: "warmup", ms: warmupMin * 60_000 });
  out.push({ kind: "ready", ms: READY_MS });
  for (let r = 1; r <= ROUNDS; r++) {
    out.push({ kind: "work", ms: WORK_S * 1000, round: r });
    out.push({ kind: "rest", ms: REST_S * 1000, round: r });
  }
  return out;
}

// A voice calls each switch, so you can follow it by ear: "Begin warm-up!", "Get ready!", "Sprint!", "Rest!",
// "Three, two, one" over the last seconds of each phase but the warm-up, and a cheer at the end.
const CUE: Record<Kind, Clip> = { warmup: "warmup", ready: "ready", work: "sprint", rest: "rest" };
const COUNT: Record<number, Clip> = { 3: "three", 2: "two", 1: "one" };

const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** A clock reading's width in em, which sizes the clock to fit (.workout-clock in globals.css).
 *  Anton has no fixed-width digits: most are 0.5em wide, a 1 is 0.34em and a colon 0.25em (plus a hair to spare). */
const clockEms = (reading: string) => [...reading].reduce((w, c) => w + (c === ":" ? 0.26 : c === "1" ? 0.35 : 0.51), 0);

const ICON = {
  pause: "M6 4h4v16H6zM14 4h4v16h-4z",
  play: "M7 4v16l13-8z",
  skip: "M5 4v16l11-8zM16 4h3v16h-3z",
  stop: "M5 5h14v14H5z",
  close: "M5.7 4.3 12 10.6l6.3-6.3 1.4 1.4-6.3 6.3 6.3 6.3-1.4 1.4-6.3-6.3-6.3 6.3-1.4-1.4 6.3-6.3-6.3-6.3z",
};
/** One line of text tall, so buttons keep their height when an icon and a word swap places. */
const Icon = ({ d }: { d: string }) => (
  <svg viewBox="3 3 18 18" fill="currentColor" className="mx-auto h-[1lh] w-8" aria-hidden>
    <path d={d} />
  </svg>
);

export default function HiitTimer() {
  const [run, setRun] = useState<Run | null>(null);
  const [now, setNow] = useState(0);
  /** Stop was tapped: the footer shows "Confirm stop" and "Cancel" until one is chosen. */
  const [askStop, setAskStop] = useState(false);
  const [warmupMin, setWarmupMin] = useState(5);
  const info = useRef<HTMLDialogElement>(null);
  const runRef = useRef<Run | null>(null);
  const counted = useRef("");
  const wake = useRef<WakeLockSentinel | null>(null);

  // Load the voice clips up front, so "Begin warm-up!" plays the moment the button is tapped.
  useEffect(() => {
    void loadVoice();
  }, []);

  const update = useCallback((r: Run | null) => {
    runRef.current = r;
    setRun(r);
  }, []);

  const finished = !!run && run.idx >= run.phases.length;
  const running = !!run && !finished && run.endsAt !== null;
  // Only while a workout is on: if the last rest ends mid-question, the question goes with it.
  const asking = askStop && !!run && !finished;

  // Keep the screen on from start until the last rest ends.
  const awake = !!run && !finished;
  useEffect(() => {
    if (!awake || !("wakeLock" in navigator)) return;
    let cancelled = false;
    navigator.wakeLock
      .request("screen")
      .then((s) => {
        if (cancelled) void s.release();
        else wake.current = s;
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      wake.current?.release().catch(() => {});
      wake.current = null;
    };
  }, [awake]);

  // The clock. Phase boundaries chain off the previous end time, so there's no drift over 16 phases.
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      let r = runRef.current;
      if (!r || r.endsAt === null) return;
      if (t >= r.endsAt) {
        let { idx, endsAt } = r;
        while (idx < r.phases.length && t >= endsAt!) {
          idx++;
          if (idx < r.phases.length) endsAt = endsAt! + r.phases[idx].ms;
        }
        r = { ...r, idx, endsAt: idx < r.phases.length ? endsAt : null, remaining: 0 };
        update(r);
        say(idx >= r.phases.length ? "done" : CUE[r.phases[idx].kind]);
        return;
      }
      const secs = Math.ceil((r.endsAt - t) / 1000);
      const key = `${r.idx}:${secs}`;
      if (secs <= 3 && counted.current !== key && r.phases[r.idx].kind !== "warmup") {
        counted.current = key;
        say(COUNT[secs]);
      }
    }, 100);
    return () => clearInterval(id);
  }, [running, update]);

  const start = () => {
    const phases = buildPhases(warmupMin);
    const t = Date.now();
    setNow(t);
    setAskStop(false);
    update({ phases, idx: 0, endsAt: t + phases[0].ms, remaining: phases[0].ms });
    say(CUE[phases[0].kind]);
  };
  const togglePause = useCallback(() => {
    const r = runRef.current;
    if (!r || r.idx >= r.phases.length) return;
    const t = Date.now();
    setNow(t);
    if (r.endsAt !== null) update({ ...r, remaining: Math.max(0, r.endsAt - t), endsAt: null });
    else update({ ...r, endsAt: t + r.remaining });
  }, [update]);
  const skip = () => {
    const r = runRef.current;
    if (!r || r.idx >= r.phases.length) return;
    const idx = r.idx + 1;
    const t = Date.now();
    setNow(t);
    if (idx >= r.phases.length) {
      update({ ...r, idx, endsAt: null, remaining: 0 });
      say("done");
      return;
    }
    const ms = r.phases[idx].ms;
    update({ ...r, idx, endsAt: r.endsAt === null ? null : t + ms, remaining: ms });
    say(CUE[r.phases[idx].kind]);
  };
  /** Back to the start screen. During a workout it runs only from "Confirm stop", so a stray tap mid-sprint doesn't end it. */
  const stop = useCallback(() => {
    counted.current = "";
    setAskStop(false);
    update(null);
  }, [update]);

  // Space = pause/resume. During a workout Esc asks to stop, like the Stop button: Enter confirms, Esc again cancels.
  // On the Done screen Esc goes straight back to the start.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const r = runRef.current;
      if (!r) return;
      if (r.idx >= r.phases.length) {
        if (e.key === "Escape") stop();
      } else if (e.key === "Escape") setAskStop((a) => !a);
      // A focused button handles its own Enter, so Enter on "Cancel" doesn't stop.
      else if (e.key === "Enter" && askStop && !(e.target instanceof HTMLButtonElement)) stop();
      else if (e.key === " ") {
        e.preventDefault();
        togglePause();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [askStop, stop, togglePause]);

  const phase = run && !finished ? run.phases[run.idx] : null;
  const leftMs = !run || finished ? 0 : run.endsAt !== null ? Math.max(0, run.endsAt - now) : run.remaining;
  const sprint = phase?.kind === "work";
  const paused = !!phase && run?.endsAt === null;
  const accent = phase?.kind === "rest" ? "text-lab" : phase?.kind === "warmup" ? "text-ember" : "text-bone";
  const shown = phase ? (phase.kind === "warmup" ? mmss(leftMs) : String(Math.ceil(leftMs / 1000))) : "";

  // The tab title follows along, so a glance at the tab works too. On the start screen it keeps the
  // title from the page's metadata, so search engines that run the script still see the full title.
  const pageTitle = useRef("");
  useEffect(() => {
    pageTitle.current ||= document.title;
    document.title = phase ? `${LABEL[phase.kind]} ${shown}${phase.round ? ` · ${phase.round}/${ROUNDS}` : ""}` : finished ? "Done · HIIT Timer" : pageTitle.current;
  }, [phase, shown, finished]);

  return (
    <div className={`fixed inset-0 flex flex-col transition-colors duration-300 ${sprint ? "bg-blood text-ink" : "bg-ink text-bone"}`}>
      {/* The start screen only: during a workout every pixel goes to the clock. */}
      {!run && (
        <header className="relative flex h-16 shrink-0 items-center justify-center">
          <h1 className="display text-2xl md:text-3xl tracking-wide">
            <span className="text-blood">HIIT</span> Timer
          </h1>
          <button
            onClick={() => info.current?.showModal()}
            aria-label="How it works"
            title="How it works"
            className="group absolute right-2 md:right-6 grid size-12 place-items-center"
          >
            <span aria-hidden className="grid size-7 place-items-center rounded-full border border-dust text-sm font-medium text-dust group-hover:border-bone group-hover:text-bone">
              i
            </span>
          </button>
        </header>
      )}

      {/* Phase changes are announced once, not every second. */}
      <div className="sr-only" aria-live="assertive">
        {asking ? "Stop this workout?" : finished ? "Done" : phase ? `${LABEL[phase.kind]}${phase.round ? `, round ${phase.round} of ${ROUNDS}` : ""}` : ""}
      </div>

      {/* Safe centering: on a screen too short for the start screen, it starts at the top and scrolls instead of spilling under the header.
          A size container, so the workout screen can size its clock to the room it has. That always fits, so it never scrolls
          (Anton's tall font box would otherwise make the clock scrollable by a few pixels). */}
      <main
        className={`flex-1 min-h-0 flex flex-col items-center justify-center-safe px-4 py-2 text-center ${run && !finished ? "overflow-hidden" : "overflow-y-auto"}`}
        style={{ containerType: "size" }}
      >
        {!run ? (
          // Stacked, or side by side in the short layout, so Start is on screen without scrolling.
          <div className="w-full max-w-md short:flex short:max-w-3xl short:items-center short:gap-8">
            <div className="short:shrink-0">
              <h2 className="display text-[clamp(4rem,16vw,6.5rem)] short:text-[clamp(2.5rem,9vw,5.5rem)] leading-none">{ROUNDS} rounds</h2>
              {/* Red and green, the same as the sprint and rest screens. */}
              <p className="display mt-3 text-[clamp(1.8rem,7vw,2.6rem)] short:text-[clamp(1.2rem,4vw,2.4rem)] leading-tight">
                <span className="text-blood">{WORK_S} seconds sprint</span>
                <br />
                <span className="text-lab">{REST_S} seconds rest</span>
              </p>
            </div>
            <div className="mt-10 short:mt-0 short:flex-1">
              {/* Orange, the same as the warm-up clock. */}
              <fieldset>
                <legend className="mono-label mx-auto mb-2 !text-xs">Warm up</legend>
                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                  {WARMUPS.map((m) => (
                    <label
                      key={m}
                      className="btn relative cursor-pointer border border-line py-3 text-xl text-dust hover:text-bone has-checked:border-ember has-checked:text-ember has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-bone"
                    >
                      <input type="radio" name="warmup" className="sr-only" checked={warmupMin === m} onChange={() => setWarmupMin(m)} />
                      {m ? `${m} min` : "None"}
                    </label>
                  ))}
                </div>
              </fieldset>
              <button onClick={start} className="btn mt-3 w-full bg-bone py-4 text-3xl text-ink hover:bg-white">
                Start
              </button>
            </div>
          </div>
        ) : finished ? (
          <div>
            <div className="display text-[clamp(4rem,18vw,10rem)] leading-none text-lab">Done.</div>
            <button onClick={() => update(null)} className="btn mt-8 bg-bone text-ink text-2xl px-10 py-4 hover:bg-white">
              Go again
            </button>
          </div>
        ) : (
          phase && (
            // Stacked: round, phase, clock. In the short layout (a phone on its side) the two labels
            // sit in a column left of the clock; otherwise their wrapper is display: contents.
            <div className="workout flex flex-col items-center short:flex-row short:gap-6">
              <div className="contents short:flex short:flex-col short:items-center short:w-[17rem] short:shrink-0">
                {/* Blank before round 1, but it keeps its line so the clock doesn't move when the sprint starts. */}
                <div className={`display text-3xl leading-none ${sprint ? "" : "text-dust"}`}>{phase.round ? `${phase.round}/${ROUNDS}` : "\u00a0"}</div>
                <div className={`workout-name display leading-none mt-2 ${sprint ? "" : accent}`}>{paused ? "Paused" : LABEL[phase.kind]}</div>
              </div>
              {/* Sized for the phase's first reading, so 10:00 doesn't jump to a bigger 9:59. */}
              <div
                className={`workout-clock display leading-[0.9] mt-3 md:mt-4 short:mt-0 whitespace-nowrap ${sprint ? "" : accent} ${paused ? "opacity-40" : ""}`}
                style={{ "--ems": clockEms(phase.kind === "warmup" ? mmss(phase.ms) : String(phase.ms / 1000)) } as React.CSSProperties}
                aria-hidden
              >
                {shown}
              </div>
            </div>
          )
        )}
      </main>

      {run && !finished && (
        <footer className="bg-ink border-t border-line px-4 md:px-8 pt-4 pb-6 short:py-2">
          {/* One cell per sprint and rest: red = sprint, green = rest. Filled = done. */}
          <div className="mx-auto max-w-3xl grid gap-1.5" style={{ gridTemplateColumns: `repeat(${ROUNDS}, minmax(0, 1fr))` }} aria-hidden>
            {Array.from({ length: ROUNDS }, (_, i) => (
              <div key={i} className="flex gap-0.5">
                {(["work", "rest"] as const).map((k) => {
                  const at = run.phases.findIndex((p) => p.kind === k && p.round === i + 1);
                  const fill = at < run.idx ? 1 : at === run.idx ? 1 - leftMs / run.phases[at].ms : 0;
                  return (
                    <div key={k} className={`h-3 short:h-2 flex-1 ${k === "work" ? "bg-blood/25" : "bg-lab/20"}`}>
                      <div className={`h-full ${k === "work" ? "bg-blood" : "bg-lab"}`} style={{ width: `${Math.max(0, Math.min(1, fill)) * 100}%` }} />
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          {/* Pause, Skip and Stop in three equal columns. Stop asks first: Pause and Skip give way to "Confirm stop", and
              Stop's own spot turns into "Cancel", so a stray second tap on Stop can't end the workout. */}
          <div className="mt-4 short:mt-2 mx-auto max-w-md grid grid-cols-3 gap-2 sm:gap-3">
            {asking ? (
              <button onClick={stop} className="btn col-span-2 bg-blood text-ink border border-blood px-2 py-3 short:py-1.5 text-xl hover:bg-bone hover:border-bone">
                Confirm stop
              </button>
            ) : (
              <>
                <button
                  onClick={togglePause}
                  aria-label={paused ? "Resume" : "Pause"}
                  title={paused ? "Resume" : "Pause"}
                  className="btn border border-bone text-bone px-2 py-3 short:py-1.5 text-xl hover:bg-slab"
                >
                  <Icon d={paused ? ICON.play : ICON.pause} />
                </button>
                <button onClick={skip} aria-label="Skip" title="Skip" className="btn border border-line text-dust px-2 py-3 short:py-1.5 text-xl hover:text-bone hover:border-bone">
                  <Icon d={ICON.skip} />
                </button>
              </>
            )}
            {/* One button that flips between Stop and Cancel, so keyboard focus stays on it. */}
            <button
              onClick={() => setAskStop(!asking)}
              aria-label={asking ? "Cancel" : "Stop"}
              title={asking ? undefined : "Stop"}
              className={`btn border px-2 py-3 short:py-1.5 text-xl ${asking ? "border-bone text-bone hover:bg-slab" : "border-line text-dust hover:text-bone hover:border-bone"}`}
            >
              {asking ? "Cancel" : <Icon d={ICON.stop} />}
            </button>
          </div>
        </footer>
      )}

      {/* Everything there is to read, out of the way. Esc, the × or a tap outside closes it. */}
      <dialog
        ref={info}
        aria-labelledby="info-title"
        onClick={(e) => e.target === e.currentTarget && e.currentTarget.close()}
        className="m-auto w-[calc(100%-2rem)] max-w-md border border-line bg-slab text-bone backdrop:bg-ink/80"
      >
        <div className="p-6">
          <div className="flex items-center justify-between">
            <h2 id="info-title" className="display text-2xl">
              How it works
            </h2>
            <button onClick={() => info.current?.close()} aria-label="Close" className="-m-3 grid size-12 place-items-center text-dust hover:text-bone">
              <Icon d={ICON.close} />
            </button>
          </div>
          <div className="mt-4 grid gap-3">
            <p>Sprint near-all-out, rest easy. Run, bike, row, or anything you can push hard without getting hurt.</p>
            <p>A voice calls each switch, so you can follow it by ear.</p>
            <p>Best just before you learn or work: {(ROUNDS * (WORK_S + REST_S)) / 60} minutes of intervals get you alert and focused.</p>
            {/* No use on a phone. */}
            <p className="pointer-coarse:hidden">Space pauses. Esc stops.</p>
          </div>
          <p className="mt-6 border-t border-line pt-4 text-sm text-dust">
            Based on the book <cite>Protocols</cite> by Andrew Huberman.{" "}
            <a href="https://github.com/plabradorjr/hiit-timer" target="_blank" rel="noopener noreferrer" className="whitespace-nowrap underline underline-offset-2 hover:text-bone">
              Open source
            </a>
          </p>
        </div>
      </dialog>
    </div>
  );
}
