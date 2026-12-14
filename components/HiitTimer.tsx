"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { gong, tone } from "@/lib/audio";

/* ------------------------------------------------------------------ */
/*  HIIT Timer: 8 × (30s sprint + 30s rest), readable mid-sprint.      */
/*  Sprint = the whole screen goes red. Rest = dark with green digits. */
/* ------------------------------------------------------------------ */

const WORK_S = 30;
const REST_S = 30;
const ROUNDS = 8;
const READY_MS = 5000;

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

// Distinct cues so you can follow it by ear: two high beeps = go, one low tone = rest, ticks = last 3 seconds.
const cue = {
  work: () => [0, 160].forEach((d) => setTimeout(() => tone(880, 140, 0.25, "square"), d)),
  rest: () => tone(330, 450, 0.22, "triangle"),
  ready: () => tone(520, 120, 0.15),
  warmup: () => tone(440, 200, 0.15),
  count: () => tone(1100, 70, 0.12, "square"),
};

const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** A clock reading's width in em, which sizes the clock to fit (.workout-clock in globals.css).
 *  Anton has no fixed-width digits: most are 0.5em wide, a 1 is 0.34em and a colon 0.25em (plus a hair to spare). */
const clockEms = (reading: string) => [...reading].reduce((w, c) => w + (c === ":" ? 0.26 : c === "1" ? 0.35 : 0.51), 0);

export default function HiitTimer() {
  const [run, setRun] = useState<Run | null>(null);
  const [now, setNow] = useState(0);
  /** Stop was tapped: the footer asks "Keep going" or "Stop workout" until one is chosen. */
  const [askStop, setAskStop] = useState(false);
  const runRef = useRef<Run | null>(null);
  const beeped = useRef("");
  const wake = useRef<WakeLockSentinel | null>(null);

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
        if (idx >= r.phases.length) gong();
        else cue[r.phases[idx].kind]();
        return;
      }
      const secs = Math.ceil((r.endsAt - t) / 1000);
      const key = `${r.idx}:${secs}`;
      if (secs <= 3 && beeped.current !== key && r.phases[r.idx].kind !== "warmup") {
        beeped.current = key;
        cue.count();
      }
    }, 100);
    return () => clearInterval(id);
  }, [running, update]);

  const start = (warmupMin: number) => {
    const phases = buildPhases(warmupMin);
    const t = Date.now();
    setNow(t);
    setAskStop(false);
    update({ phases, idx: 0, endsAt: t + phases[0].ms, remaining: phases[0].ms });
    cue[phases[0].kind]();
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
      gong();
      return;
    }
    const ms = r.phases[idx].ms;
    update({ ...r, idx, endsAt: r.endsAt === null ? null : t + ms, remaining: ms });
    cue[r.phases[idx].kind]();
  };
  /** Back to the start screen. During a workout it runs only from "Stop workout", so a stray tap mid-sprint doesn't end it. */
  const stop = useCallback(() => {
    beeped.current = "";
    setAskStop(false);
    update(null);
  }, [update]);

  // Space = pause/resume. During a workout Esc asks to stop: Enter stops, Esc again keeps going.
  // On the Done screen Esc goes straight back to the start.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const r = runRef.current;
      if (!r) return;
      if (r.idx >= r.phases.length) {
        if (e.key === "Escape") stop();
      } else if (e.key === "Escape") setAskStop((a) => !a);
      // A focused button handles its own Enter, so Enter on "Keep going" doesn't stop.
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
  const next = run && !finished ? run.phases[run.idx + 1] : undefined;
  const sprint = phase?.kind === "work";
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
      {/* Three columns so the name sits dead center whether or not Stop is showing. */}
      <header className="grid grid-cols-[1fr_auto_1fr] items-center px-4 md:px-8 py-4 short:py-1.5">
        <span aria-hidden />
        <h1 className="display text-2xl md:text-3xl tracking-wide">
          <span className={sprint ? "" : "text-blood"}>HIIT</span> Timer
        </h1>
        <div className="justify-self-end">
          {run && !finished && !asking && (
            <button onClick={() => setAskStop(true)} className={`mono-label px-2 py-1 ${sprint ? "!text-ink" : "hover:!text-bone"}`}>
              Stop ✕
            </button>
          )}
        </div>
      </header>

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
          <div className="max-w-md">
            <h2 className="display text-[clamp(3rem,11vw,5.5rem)] leading-none">{ROUNDS} rounds</h2>
            {/* Red and green, the same as the sprint and rest screens. */}
            <p className="display mt-3 text-[clamp(1.6rem,6vw,2.4rem)] leading-tight">
              <span className="text-blood">{WORK_S} seconds sprint</span>
              <br />
              <span className="text-lab">{REST_S} seconds rest</span>
            </p>
            <p className="mt-4 text-dust">
              {(ROUNDS * (WORK_S + REST_S)) / 60} minutes of intervals to get alert and focused right before you learn or work. Sprint near-all-out,
              rest easy. Run, bike, row, or anything you can push hard without getting hurt.
            </p>
            <div className="mt-8 grid gap-3">
              <button onClick={() => start(5)} className="btn bg-bone text-ink text-2xl py-4 hover:bg-white">
                Warm up 5 min, then go
              </button>
              <button onClick={() => start(10)} className="btn border border-bone text-2xl py-4 hover:bg-slab">
                Warm up 10 min
              </button>
              <button onClick={() => start(0)} className="btn border border-line text-dust text-xl py-3 hover:text-bone hover:border-bone">
                I&apos;m warm. Start sprints
              </button>
            </div>
            <p className="mt-6 text-sm text-dust">Beeps mark each switch, so you can follow it by ear. Space pauses.</p>
            <p className="mt-3 text-xs text-dust">Based on the book <cite>Protocols</cite> by Andrew Huberman.</p>
          </div>
        ) : finished ? (
          <div>
            <div className="display text-[clamp(4rem,18vw,10rem)] leading-none text-lab">Done.</div>
            <p className="mt-4 text-dust max-w-sm mx-auto">
              {ROUNDS} rounds in the bank. Catch your breath, then sit down and start your work while the adrenaline&apos;s up.
            </p>
            <button onClick={() => update(null)} className="btn mt-8 bg-bone text-ink text-2xl px-10 py-4 hover:bg-white">
              Go again
            </button>
          </div>
        ) : (
          phase && (
            // Stacked: round, phase, clock, next. In the short layout (a phone on its side) the three labels
            // sit in a column left of the clock; otherwise their wrapper is display: contents and order-1 puts "next" last.
            <div className="workout flex flex-col items-center short:flex-row short:gap-6">
              <div className="contents short:flex short:flex-col short:items-center short:w-[17rem] short:shrink-0">
                <div className={`mono-label text-base md:text-lg short:text-sm ${sprint ? "!text-ink" : ""}`}>
                  {phase.round ? `Round ${phase.round} of ${ROUNDS}` : phase.kind === "ready" ? `Round 1 of ${ROUNDS} is next` : "Easy pace. Get warm."}
                </div>
                <div className={`workout-name display leading-none mt-2 ${sprint ? "" : accent}`}>{LABEL[phase.kind]}</div>
                <div className={`order-1 mono-label mt-3 md:mt-4 short:mt-3 text-sm md:text-base short:text-sm ${sprint ? "!text-ink" : ""}`}>
                  {run.endsAt === null ? "Paused" : next ? `Next: ${LABEL[next.kind]}${next.kind === "work" || next.kind === "rest" ? ` ${next.ms / 1000} seconds` : ""}` : "Last one"}
                </div>
              </div>
              {/* Sized for the phase's first reading, so 10:00 doesn't jump to a bigger 9:59. */}
              <div
                className={`workout-clock display leading-[0.9] mt-3 md:mt-4 short:mt-0 whitespace-nowrap ${sprint ? "" : accent} ${run.endsAt === null ? "opacity-40" : ""}`}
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
        <footer className="bg-ink border-t border-line px-4 md:px-8 py-4 short:py-2">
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
          {/* After Stop, the same two spots ask instead. "Keep going" takes Pause's spot, so a stray second tap doesn't end the workout. */}
          <div className="mt-4 short:mt-2 flex flex-wrap items-center justify-center gap-3">
            {asking ? (
              <>
                <button onClick={() => setAskStop(false)} className="btn border border-bone text-bone px-8 py-3 short:py-1.5 text-xl hover:bg-slab">
                  Keep going
                </button>
                <button onClick={stop} className="btn bg-blood text-ink px-5 py-3 short:py-1.5 text-xl border border-blood hover:bg-bone hover:border-bone">
                  Stop workout
                </button>
              </>
            ) : (
              <>
                <button onClick={togglePause} className="btn border border-bone text-bone px-8 py-3 short:py-1.5 text-xl hover:bg-slab">
                  {run.endsAt === null ? "Resume" : "Pause"}
                </button>
                <button onClick={skip} className="btn border border-line text-dust px-5 py-3 short:py-1.5 text-xl hover:text-bone hover:border-bone">
                  Skip →
                </button>
              </>
            )}
          </div>
        </footer>
      )}

      {/* Dark on every screen, so it continues the workout footer instead of sitting on the red. New tab keeps a running workout going. */}
      {/* Hidden during a workout in the short layout, where every pixel of height goes to the clock. */}
      <div className={`bg-ink pt-1 pb-3 text-center ${run && !finished ? "short:hidden" : ""}`}>
        <a
          href="https://github.com/plabradorjr/hiit-timer"
          target="_blank"
          rel="noopener noreferrer"
          className="mono-label px-2 py-1 hover:!text-bone"
        >
          Open source
        </a>
      </div>
    </div>
  );
}
