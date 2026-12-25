// Uji demo meong di Chrome headless. Mikrofon diganti file WAV (mikrofon asli tidak pernah dinyalakan).
// Klik satu per satu semua kontrol, keadaan kosong/memuat/galat, keyboard, lebar layar,
// dan memastikan peluang di browser sama dengan hitungan Node untuk tiga contoh.
// Pemakaian: node uji_lengkap.js  (server: python3 -m http.server 8766 --bind 127.0.0.1 -d ../web)
const puppeteer = require("puppeteer-core");
const fs = require("fs");
const path = require("path");
const F = require("../web/fitur.js");
const M = require("../web/model.js");

const U = process.env.TES_KERJA || "/tmp/claude-1000/s/936737919055/scratchpad/meong_uji";
const URL = "http://127.0.0.1:8766/";
const WEB = path.join(__dirname, "..", "web");
const tidur = (ms) => new Promise((r) => setTimeout(r, ms));
const hasil = [];
const catat = (nama, lulus, bukti) => hasil.push(`${lulus ? "LULUS" : "GAGAL"}  ${nama}: ${bukti}`);

function bacaWav(file) {
  const b = fs.readFileSync(file);
  const i = b.indexOf("data") + 8, n = (b.length - i) >> 1, y = new Float32Array(n);
  for (let k = 0; k < n; k++) y[k] = b.readInt16LE(i + 2 * k) / 32768;
  return y;
}
const model = M.siapkan(JSON.parse(fs.readFileSync(path.join(WEB, "model.json"), "utf8")));
function peluangNode(file) {
  const f = F.hitung(bacaWav(file));
  const nilai = Object.fromEntries(f.nama.map((n, i) => [n, f.nilai[i]]));
  return M.peluang(model, model.kolom.map((k) => nilai[k]));
}

async function bukaHalaman(browser, galat, siapkan) {
  const page = await browser.newPage();
  await page.setCacheEnabled(false);
  await page.setViewport({ width: 1366, height: 900 });
  page.on("console", (m) => { if (m.type() === "error") galat.push(m.text()); });
  page.on("pageerror", (e) => galat.push(`pageerror: ${e.message}`));
  // Simpan setiap aliran mikrofon supaya uji bisa memastikan mikrofon dimatikan setelah merekam.
  await page.evaluateOnNewDocument(() => {
    window.__aliran = [];
    const asli = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => { const s = await asli(c); window.__aliran.push(s); return s; };
  });
  if (siapkan) await siapkan(page);
  return page;
}
const teks = (page, sel) => page.$eval(sel, (n) => n.textContent.trim());
const tunggu = (page, fn, arg, ms = 20000) => page.waitForFunction(fn, { timeout: ms, polling: 50 }, arg);
const tungguSelesai = (page) => tunggu(page, () => ["hasil", "galat"].includes(document.getElementById("panggung").dataset.keadaan) && !document.querySelector("[data-contoh]").disabled);
const keadaan = (page) => page.$eval("#panggung", (n) => n.dataset.keadaan);

(async () => {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: true, userDataDir: `${U}/profil`,
    args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
      `--use-file-for-fake-audio-capture=${U}/mik.wav`, "--no-first-run"],
  });
  const galatKonsol = [];
  const page = await bukaHalaman(browser, galatKonsol);

  // 1. keadaan memuat lalu kosong
  await page.goto(URL, { waitUntil: "networkidle0" });
  const judul = await teks(page, "#layar-judul");
  const terkunci = await page.$$eval("button, input", (a) => a.filter((n) => n.disabled).length);
  catat("keadaan kosong setelah model dimuat", judul === "Belum ada suara" && terkunci === 0, `layar "${judul}", ${terkunci} kontrol terkunci, tebakan "${await teks(page, "#tebakan")}"`);
  await page.screenshot({ path: `${U}/foto_kosong_1366.png`, fullPage: true });

  // 2. nav
  for (const a of await page.$$eval("nav a", (x) => x.map((n) => n.getAttribute("href")))) {
    await page.click(`nav a[href="${a}"]`);
    await tidur(150);
    const ada = await page.$(a);
    const y = ada ? await page.$eval(a, (n) => Math.round(n.getBoundingClientRect().top)) : null;
    catat(`nav ${a}`, !!ada && y < 60, `bagian ada, jarak ke atas layar ${y}px, alamat ${page.url().replace(URL, "/")}`);
  }
  await page.evaluate(() => window.scrollTo(0, 0));

  // 3. tiga contoh: tebakan di halaman dan kesamaan peluang browser vs Node
  for (const nama of ["menunggu_makan", "disikat", "sendirian"]) {
    await page.click(`[data-contoh="${nama}"]`);
    await tungguSelesai(page);
    const ref = peluangNode(path.join(WEB, "contoh", `${nama}.wav`));
    const browserP = await page.evaluate(async (nama) => {
      const m = ModelMeong.siapkan(await (await fetch("model.json")).json());
      const buf = await (await fetch(`contoh/${nama}.wav`)).arrayBuffer();
      // Baca PCM 16-bit langsung, sama seperti app.js untuk file WAV
      const dv = new DataView(buf), i0 = new TextDecoder().decode(new Uint8Array(buf)).indexOf("data") + 8;
      const y = new Float32Array((buf.byteLength - i0) >> 1);
      for (let k = 0; k < y.length; k++) y[k] = dv.getInt16(i0 + 2 * k, true) / 32768;
      const f = FiturMeong.hitung(y);
      const v = Object.fromEntries(f.nama.map((n, i) => [n, f.nilai[i]]));
      return ModelMeong.peluang(m, m.kolom.map((k) => v[k]));
    }, nama);
    const selisih = Math.max(...ref.map((v, i) => Math.abs(v - browserP[i])));
    const tampil = await page.$$eval("#peluang li", (li) => li.map((n) => `${n.querySelector(".p-nama").textContent} ${n.querySelector(".p-angka").textContent}`));
    const NAMA = { F: "Menunggu makan", B: "Disikat", I: "Sendirian di tempat asing" };
    const teratasRef = NAMA[model.kelas[ref.indexOf(Math.max(...ref))]];
    const teb = await teks(page, "#tebakan");
    const harapTampil = ["F", "B", "I"].map((k) => `${NAMA[k]} ${Math.round(ref[model.kelas.indexOf(k)] * 100)}%`);
    catat(`contoh ${nama}`, (await keadaan(page)) === "hasil" && teb === teratasRef && selisih < 1e-12 && tampil.join() === harapTampil.join(),
      `tebakan "${teb}" (Node: "${teratasRef}"), selisih peluang browser vs Node ${selisih.toExponential(1)}, tampil [${tampil.join(", ")}], ${await teks(page, "#kabar")}`);
    await page.screenshot({ path: `${U}/foto_contoh_${nama}.png`, fullPage: true });
  }
  const pemutar = await page.$eval("#pemutar", (n) => !n.hidden);
  const srcPutar = await page.$eval("#putar", (n) => n.getAttribute("src"));
  catat("pemutar suara contoh", pemutar && srcPutar === "contoh/sendirian.wav", `terlihat ${pemutar}, src ${srcPutar}`);

  // 4. pilih file: OGG Opus, lalu empat file yang harus ditolak
  const input = await page.$("#pilih-file");
  await input.uploadFile(`${U}/meong.ogg`);
  await tungguSelesai(page);
  catat("pilih file OGG Opus", (await keadaan(page)) === "hasil", `tebakan "${await teks(page, "#tebakan")}", ${await teks(page, "#kabar")}, pemutar src ${(await page.$eval("#putar", (n) => n.src)).slice(0, 5)}`);
  // dua suara dengan jeda 1,5 detik: meong sendirian dipelankan, meong disikat utuh. Yang terkeras harus dipilih.
  await input.uploadFile(`${U}/dua.wav`);
  await tungguSelesai(page);
  const kabarDua = await teks(page, "#kabar");
  catat("file berisi dua meong", (await teks(page, "#tebakan")) === "Disikat" && kabarDua.includes("0,98 detik") && kabarDua.includes("hanya yang terkeras"),
    `tebakan "${await teks(page, "#tebakan")}", ${kabarDua}`);
  await page.screenshot({ path: `${U}/foto_dua_meong.png` });
    for (const [file, harap] of [["hening.wav", "Tidak ada meong yang terdengar"], ["panjang.wav", "Suara terlalu panjang"],
    ["nada10.wav", "Suaranya terlalu panjang"], ["bukan.wav", "File tidak bisa dibaca"]]) {
    await input.uploadFile(`${U}/${file}`);
    await tungguSelesai(page);
    const j = await teks(page, "#layar-judul");
    const bersih = (await teks(page, "#tebakan")) === "Belum ada" && (await teks(page, "#peluang")) === "Belum ada tebakan.";
    catat(`file ditolak ${file}`, (await keadaan(page)) === "galat" && j === harap && bersih, `layar "${j}", hasil lama dibersihkan ${bersih}, kabar "${await teks(page, "#kabar")}"`);
  }
  await page.screenshot({ path: `${U}/foto_galat.png`, fullPage: true });
  await page.click('[data-contoh="disikat"]');
  await tungguSelesai(page);
  catat("pulih setelah galat", (await keadaan(page)) === "hasil", `contoh disikat lagi: "${await teks(page, "#tebakan")}"`);

  // 5. rekam dengan mikrofon palsu, berhenti manual
  await page.click("#tombol-rekam");
  await tunggu(page, () => document.getElementById("panggung").dataset.keadaan === "merekam" && document.getElementById("tombol-rekam").textContent === "Berhenti");
  await tidur(1200);
  const saatRekam = await page.evaluate(() => ({
    kabar: document.getElementById("kabar").textContent,
    contohTerkunci: document.querySelector("[data-contoh]").disabled,
    fileTerkunci: document.getElementById("pilih-file").disabled,
    bingkai: getComputedStyle(document.getElementById("panggung")).borderTopColor,
    layar: document.getElementById("layar").hidden,
  }));
  await page.screenshot({ path: `${U}/foto_merekam.png` });
  await tidur(1300);
  await page.click("#tombol-rekam");
  await tungguSelesai(page);
  const mikMati = await page.evaluate(() => window.__aliran.every((s) => s.getTracks().every((t) => t.readyState === "ended")));
  catat("rekam lalu Berhenti", (await keadaan(page)) === "hasil" && saatRekam.contohTerkunci && saatRekam.fileTerkunci && mikMati,
    `saat merekam: kabar "${saatRekam.kabar}", bingkai ${saatRekam.bingkai}, gelombang tampil ${saatRekam.layar}, contoh & file terkunci ${saatRekam.contohTerkunci && saatRekam.fileTerkunci}; sesudah: tebakan "${await teks(page, "#tebakan")}", ${await teks(page, "#kabar")}, mikrofon mati ${mikMati}, tombol "${await teks(page, "#tombol-rekam")}"`);
  const srcRekam = await page.$eval("#putar", (n) => n.src);
  catat("pemutar rekaman", srcRekam.startsWith("blob:"), `src ${srcRekam.slice(0, 5)}...`);
  await page.screenshot({ path: `${U}/foto_hasil_rekam.png`, fullPage: true });

  // 6. rekam berhenti sendiri setelah 6 detik
  const mulai = Date.now();
  await page.click("#tombol-rekam");
  await tunggu(page, () => document.getElementById("panggung").dataset.keadaan === "merekam");
  await tungguSelesai(page);
  const lama = (Date.now() - mulai) / 1000;
  const mikMati2 = await page.evaluate(() => window.__aliran.every((s) => s.getTracks().every((t) => t.readyState === "ended")));
  const kabarAuto = await teks(page, "#kabar");
  catat("rekam berhenti sendiri", lama > 5.8 && lama < 8 && mikMati2 && kabarAuto.includes("hanya yang terkeras"), `berhenti setelah ${lama.toFixed(1)} detik, keadaan ${await keadaan(page)}, "${await teks(page, "#tebakan")}", ${await teks(page, "#kabar")}, mikrofon mati ${mikMati2}`);

  // 7. izin mikrofon ditolak
  const g2 = [];
  const p2 = await bukaHalaman(browser, g2, (pg) => pg.evaluateOnNewDocument(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("ditolak", "NotAllowedError"));
  }));
  await p2.goto(URL, { waitUntil: "networkidle0" });
  await p2.click("#tombol-rekam");
  await tunggu(p2, () => document.getElementById("panggung").dataset.keadaan === "galat");
  const lepas = await p2.$$eval("button, input", (a) => a.filter((n) => n.disabled).length);
  catat("izin mikrofon ditolak", (await teks(p2, "#layar-judul")) === "Izin mikrofon ditolak" && lepas === 0, `layar "${await teks(p2, "#layar-judul")}", ${lepas} kontrol masih terkunci`);
  await p2.close();

  // 8. keadaan memuat (model diperlambat) dan model gagal dimuat
  const p3 = await bukaHalaman(browser, [], async (pg) => {
    await pg.setRequestInterception(true);
    pg.on("request", async (r) => { if (r.url().endsWith("model.json")) { await tidur(1500); } r.continue(); });
  });
  await p3.goto(URL, { waitUntil: "domcontentloaded" });
  await tidur(400);
  const memuat = await p3.evaluate(() => ({ k: document.getElementById("panggung").dataset.keadaan, j: document.getElementById("layar-judul").textContent, kunci: document.getElementById("tombol-rekam").disabled }));
  await tunggu(p3, () => document.getElementById("panggung").dataset.keadaan === "diam");
  catat("keadaan memuat model", memuat.k === "memuat" && memuat.kunci, `layar "${memuat.j}", tombol rekam terkunci ${memuat.kunci}, lalu jadi diam`);
  await p3.close();
  const p4 = await bukaHalaman(browser, [], async (pg) => {
    await pg.setRequestInterception(true);
    pg.on("request", (r) => (r.url().endsWith("model.json") ? r.abort() : r.continue()));
  });
  await p4.goto(URL, { waitUntil: "networkidle0" });
  await tunggu(p4, () => document.getElementById("panggung").dataset.keadaan === "galat");
  const kunci4 = await p4.$$eval("button, input", (a) => a.every((n) => n.disabled));
  catat("model gagal dimuat", (await teks(p4, "#layar-judul")) === "Model gagal dimuat" && kunci4, `layar "${await teks(p4, "#layar-judul")}", semua kontrol terkunci ${kunci4}`);
  await p4.close();

  // 9. keyboard: urutan Tab, cincin fokus, dan Enter pada tombol contoh
  const p5 = await bukaHalaman(browser, galatKonsol);
  await p5.goto(URL, { waitUntil: "networkidle0" });
  const urutan = [];
  let cincinLabel = null, enterOk = false;
  for (let i = 0; i < 9; i++) {
    await p5.keyboard.press("Tab");
    const info = await p5.evaluate(() => {
      const a = document.activeElement;
      const lbl = a.id === "pilih-file" ? getComputedStyle(a.nextElementSibling).outlineStyle : null;
      return { nama: a.id || a.getAttribute("href") || a.dataset.contoh || a.tagName, cincin: getComputedStyle(a).outlineStyle, lbl };
    });
    urutan.push(info.nama);
    if (info.lbl) cincinLabel = info.lbl;
    if (info.nama === "menunggu_makan") {
      await p5.keyboard.press("Enter");
      await tungguSelesai(p5);
      enterOk = (await keadaan(p5)) === "hasil";
      break;
    }
  }
  catat("keyboard", enterOk && cincinLabel === "solid", `urutan Tab: ${urutan.join(" > ")}; cincin fokus di label file ${cincinLabel}; Enter pada contoh: ${enterOk ? "tebakan muncul" : "gagal"}`);
  await p5.close();

  // 10. lebar layar: tidak ada geser ke samping, tombol minimal 44px, foto tiap lebar
  for (const [w, h] of [[360, 780], [768, 1024], [1366, 900]]) {
    await page.setViewport({ width: w, height: h });
    await tidur(300);
    const ukur = await page.evaluate(() => {
      const kecil = [...document.querySelectorAll(".tombol, nav a")].filter((n) => n.offsetParent && n.getBoundingClientRect().height < 44).map((n) => n.textContent.trim());
      const keluar = [...document.querySelectorAll("body *")].filter((n) => n.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && n.offsetParent).map((n) => n.tagName + "." + n.className).slice(0, 5);
      const k = document.getElementById("gelombang");
      return { lebar: document.documentElement.scrollWidth, layar: document.documentElement.clientWidth, kecil, keluar, kanvas: `${k.width}x${k.height}`, panggung: Math.round(document.getElementById("panggung").getBoundingClientRect().height) };
    });
    catat(`lebar ${w}px`, ukur.lebar <= ukur.layar && ukur.kecil.length === 0 && ukur.keluar.length === 0,
      `lebar isi ${ukur.lebar}/${ukur.layar}, tombol <44px: ${ukur.kecil.length ? ukur.kecil.join("; ") : "tidak ada"}, elemen keluar layar: ${ukur.keluar.length ? ukur.keluar.join("; ") : "tidak ada"}, kanvas ${ukur.kanvas}, tinggi grafik ${ukur.panggung}px`);
    await page.screenshot({ path: `${U}/foto_hasil_${w}.png`, fullPage: true });
  }

  catat("konsol tanpa galat", galatKonsol.length === 0, galatKonsol.length ? galatKonsol.join(" | ") : "0 galat");
  await browser.close();
  console.log(hasil.join("\n"));
  console.log(`\n${hasil.filter((h) => h.startsWith("LULUS")).length}/${hasil.length} lulus`);
})().catch((e) => { console.error(e); console.log(hasil.join("\n")); process.exit(1); });
