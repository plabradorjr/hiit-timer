# HIIT Timer

A full-screen interval timer for one workout: warm up, then 8 rounds of 30 seconds near-all-out and 30 seconds easy. The whole screen turns red for each sprint and goes dark with green numbers for each rest, so you can read it from across the room. Beeps mark every switch (two high beeps = go, one low tone = rest, ticks for the last 3 seconds), and the screen stays awake while it runs.

It's based on the book *Protocols* by Andrew Huberman: a short, hard workout for getting alert and focused before a learning or work session.

## Use it (macOS)

1. Double-click **install.command** once. It installs dependencies and builds the app.
2. Double-click **start.command**. The app opens in your browser at http://localhost:3200.

Stop it by closing the Terminal window (or Ctrl+C). If it's already running, start.command just opens the browser. It also installs and rebuilds by itself when needed, so after changing the code you only need start.command.

Needs Node 20.9 or newer. To use another port: `PORT=3201 ./start.command`.

Keys: Space pauses, Esc stops.

⚠ Skip it with a heart condition or an injury. Stop if you feel chest pain or dizziness.

## Develop it

Install dependencies first (once, and again whenever package.json changes):

```sh
npm install
```

Then start the dev server, which reloads the page as you edit the code:

```sh
npm run dev
```

It runs at http://localhost:3200, the same port as start.command, so stop one before starting the other. Ctrl+C stops it. It keeps its files apart from the build that start.command runs, so you don't need to rebuild after using it.
