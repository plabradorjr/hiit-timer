# HIIT Timer

A full-screen interval timer for one workout: warm up, then 8 rounds of 30 seconds near-all-out and 30 seconds easy. The whole screen turns red for each sprint and goes dark with green numbers for each rest, so you can read it from across the room. A voice calls every switch ("Begin warm-up!", "Get ready!", "Sprint!", "Rest!", and "three, two, one" before each one), and the screen stays awake while it runs.

It's based on the book *Protocols* by Andrew Huberman: a short, hard workout for getting alert and focused before a learning or work session.

## Use it (macOS)

1. Double-click **install.command** once. It installs dependencies.
2. Double-click **start.command**. The app opens in your browser at http://localhost:3000.

Stop it by closing the Terminal window (or Ctrl+C). If it's already running, start.command just opens the browser. It runs the dev server, so changes to the code show up in the browser as you save, and it installs dependencies by itself when needed.

Needs Node 20.9 or newer. To use another port: `PORT=3001 ./start.command`.

Pick a warm-up (none, 5 or 10 minutes) and tap Start. The small **i** at the top explains the workout.

Stop sits next to Pause and Skip and asks first: tap Confirm stop to end the workout, or Cancel to keep going.

Keys: Space pauses. Esc asks to stop: Enter confirms, Esc again cancels.

⚠ Skip it with a heart condition or an injury. Stop if you feel chest pain or dizziness.

## The voice

The cues are short clips in `public/voice`, made with OpenAI text-to-speech by `scripts/make-voice.mjs`, which trims and levels them with ffmpeg. The app only plays the files; it never calls OpenAI. To remake them, for example in another voice (`nova`, `coral`, `marin`):

```sh
OPENAI_API_KEY=sk-... VOICE=nova node scripts/make-voice.mjs
```

The lines and the delivery directions are at the top of the script. `ONLY=sprint,rest` remakes just those clips.

## Develop it

Install dependencies first (once, and again whenever package.json changes):

```sh
npm install
```

Then start the dev server, which reloads the page as you edit the code:

```sh
npm run dev
```

It's the same server start.command runs, at http://localhost:3000, so use one or the other. Ctrl+C stops it.
