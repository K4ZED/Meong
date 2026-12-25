// Hitung fitur data latih dengan web/fitur.js yang sama persis dengan yang dipakai browser.
// Pemakaian: node scripts/fitur_web.mjs   (dari folder proyek) -> data/fitur_web.csv
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { SR, hitung } = require("../web/fitur.js");

// WAV PCM 16-bit mono saja (format seluruh dataset CatMeows, sudah dicek di data/daftar.csv).
function bacaWav(path) {
  const b = readFileSync(path);
  if (b.toString("ascii", 0, 4) !== "RIFF" || b.toString("ascii", 8, 12) !== "WAVE") throw new Error(`bukan WAV: ${path}`);
  let i = 12, fmt = null;
  while (i + 8 <= b.length) {
    const id = b.toString("ascii", i, i + 4), n = b.readUInt32LE(i + 4);
    if (id === "fmt ") fmt = { kanal: b.readUInt16LE(i + 10), sr: b.readUInt32LE(i + 12), bit: b.readUInt16LE(i + 22) };
    if (id === "data") {
      if (!fmt || fmt.kanal !== 1 || fmt.bit !== 16 || fmt.sr !== SR) throw new Error(`format tidak didukung: ${path}`);
      const y = new Float32Array(n / 2);
      for (let k = 0; k < y.length; k++) y[k] = b.readInt16LE(i + 8 + 2 * k) / 32768;
      return y;
    }
    i += 8 + n + (n % 2);
  }
  throw new Error(`tanpa chunk data: ${path}`);
}

const baris = readFileSync("data/daftar.csv", "utf8").trim().split("\n");
const kolomFile = baris[0].split(",").indexOf("file");
let kepala = null;
const keluar = [];
const mulai = Date.now();
for (const b of baris.slice(1)) {
  const file = b.split(",")[kolomFile];
  const { nama, nilai } = hitung(bacaWav(file));
  if (!kepala) { kepala = ["file", ...nama]; keluar.push(kepala.join(",")); }
  keluar.push([file, ...nilai.map((v) => (Number.isFinite(v) ? v.toPrecision(10) : ""))].join(","));
}
writeFileSync("data/fitur_web.csv", keluar.join("\n") + "\n");
console.log(`${keluar.length - 1} rekaman, ${kepala.length - 1} fitur, ${((Date.now() - mulai) / 1000).toFixed(1)} detik`);
