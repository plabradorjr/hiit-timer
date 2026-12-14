import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { ImageResponse } from "next/og";

// The link preview: the app's own sprint (red) and rest (dark, green digits) screens side by side.
// Rendered once at build time.

export const alt = "HIIT Timer: 8 rounds of 30 seconds sprint and 30 seconds rest";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const INK = "#0b0b0a";
const BONE = "#ece6d9";
const DUST = "#8f897c";
const BLOOD = "#e3271c";
const LAB = "#6fd3c4";

// The OG renderer reads woff but not woff2.
const font = (file: string) => readFile(join(process.cwd(), "node_modules/@fontsource", file));
const [anton, mono] = await Promise.all([
  font("anton/files/anton-latin-400-normal.woff"),
  font("jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff"),
]);

function Panel({ bg, fg, label }: { bg: string; fg: string; label: string }) {
  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: bg, color: fg }}>
      <div style={{ fontSize: 300, lineHeight: 0.9 }}>30</div>
      <div style={{ fontSize: 56, marginTop: 8 }}>{label}</div>
    </div>
  );
}

export default function Image() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", background: INK, fontFamily: "Anton", textTransform: "uppercase" }}>
        <div style={{ height: 120, display: "flex", alignItems: "center", justifyContent: "space-between", padding: "0 56px", color: BONE }}>
          <div style={{ display: "flex", fontSize: 64 }}>
            <span style={{ color: BLOOD }}>HIIT</span>
            <span style={{ marginLeft: 16 }}>Timer</span>
          </div>
          <div style={{ fontFamily: "JetBrains Mono", fontSize: 26, letterSpacing: 4, color: DUST }}>8 rounds · 8 minutes</div>
        </div>
        <div style={{ flex: 1, display: "flex" }}>
          <Panel bg={BLOOD} fg={INK} label="Seconds sprint" />
          <Panel bg={INK} fg={LAB} label="Seconds rest" />
        </div>
      </div>
    ),
    {
      ...size,
      fonts: [
        { name: "Anton", data: anton, style: "normal", weight: 400 },
        { name: "JetBrains Mono", data: mono, style: "normal", weight: 400 },
      ],
    },
  );
}
