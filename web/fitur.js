// Fitur suara meong, satu implementasi untuk browser dan Node.
// Data latih dihitung dengan file ini juga (scripts/fitur_web.mjs), jadi angka di browser sama dengan saat pelatihan.
//
// Masukan: Float32Array mono 8000 Hz (laju sampel dataset CatMeows).
// Keluaran: { nama: [...], nilai: [...] }, 100 angka.

(function (akar) {
  "use strict";

  const SR = 8000;
  const N_FFT = 512;
  const HOP = 128;
  const N_MEL = 40; // 128 filter seperti bawaan librosa terlalu rapat untuk 8 kHz dan FFT 512
  const N_MFCC = 20;
  const F0_MIN = 150;
  const F0_MAKS = 2000;
  const AMBANG_YIN = 0.15;
  const HENING_DB = -30; // bingkai di bawah 30 dB dari bingkai terkeras dianggap hening
  const JEDA_MEONG = 0.75; // detik hening pemisah dua meong; 0,5 detik mengubah fitur 6 dari 440 data latih, 0,75 tidak ada

  // Jendela Hann periodik, sama dengan scipy.signal.get_window("hann", n).
  function hann(n) {
    const w = new Float64Array(n);
    for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    return w;
  }
  const JENDELA = hann(N_FFT);

  // FFT radix-2 di tempat (re, im panjang pangkat dua).
  function fft(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const sudut = (-2 * Math.PI) / len;
      const wr = Math.cos(sudut), wi = Math.sin(sudut);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len / 2; k++) {
          const a = i + k, b = a + len / 2;
          const tr = re[b] * cr - im[b] * ci;
          const ti = re[b] * ci + im[b] * cr;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
          const ncr = cr * wr - ci * wi;
          ci = cr * wi + ci * wr;
          cr = ncr;
        }
      }
    }
  }

  // Bingkai berpusat: sinyal diberi nol N_FFT/2 di kiri dan kanan, seperti librosa center=True.
  function bingkai(y) {
    const pad = N_FFT / 2;
    const n = 1 + Math.floor(y.length / HOP);
    const hasil = [];
    for (let t = 0; t < n; t++) {
      const f = new Float64Array(N_FFT);
      const mulai = t * HOP - pad;
      for (let i = 0; i < N_FFT; i++) {
        const k = mulai + i;
        f[i] = k >= 0 && k < y.length ? y[k] : 0;
      }
      hasil.push(f);
    }
    return hasil;
  }

  function spektrumDaya(f) {
    const re = new Float64Array(N_FFT), im = new Float64Array(N_FFT);
    for (let i = 0; i < N_FFT; i++) re[i] = f[i] * JENDELA[i];
    fft(re, im);
    const p = new Float64Array(N_FFT / 2 + 1);
    for (let k = 0; k <= N_FFT / 2; k++) p[k] = re[k] * re[k] + im[k] * im[k];
    return p;
  }

  const FREK = Float64Array.from({ length: N_FFT / 2 + 1 }, (_, k) => (k * SR) / N_FFT);

  // Filter segitiga skala mel (rumus HTK), dinormalkan luasnya seperti norm="slaney".
  const hzKeMel = (f) => 2595 * Math.log10(1 + f / 700);
  const melKeHz = (m) => 700 * (Math.pow(10, m / 2595) - 1);
  const FILTER_MEL = (function () {
    const mMin = hzKeMel(0), mMaks = hzKeMel(SR / 2);
    const titik = [];
    for (let i = 0; i < N_MEL + 2; i++) titik.push(melKeHz(mMin + ((mMaks - mMin) * i) / (N_MEL + 1)));
    const filter = [];
    for (let m = 0; m < N_MEL; m++) {
      const kiri = titik[m], tengah = titik[m + 1], kanan = titik[m + 2];
      const bobot = new Float64Array(FREK.length);
      const skala = 2 / (kanan - kiri);
      for (let k = 0; k < FREK.length; k++) {
        const f = FREK[k];
        const naik = (f - kiri) / (tengah - kiri);
        const turun = (kanan - f) / (kanan - tengah);
        bobot[k] = Math.max(0, Math.min(naik, turun)) * skala;
      }
      filter.push(bobot);
    }
    return filter;
  })();

  // DCT-II ortonormal, sama dengan scipy.fft.dct(type=2, norm="ortho").
  const DCT = (function () {
    const m = [];
    for (let c = 0; c < N_MFCC; c++) {
      const baris = new Float64Array(N_MEL);
      const s = c === 0 ? Math.sqrt(1 / N_MEL) : Math.sqrt(2 / N_MEL);
      for (let j = 0; j < N_MEL; j++) baris[j] = s * Math.cos((Math.PI * c * (2 * j + 1)) / (2 * N_MEL));
      m.push(baris);
    }
    return m;
  })();

  function mfcc(p) {
    const logMel = new Float64Array(N_MEL);
    for (let m = 0; m < N_MEL; m++) {
      let s = 0;
      const w = FILTER_MEL[m];
      for (let k = 0; k < p.length; k++) s += w[k] * p[k];
      logMel[m] = 10 * Math.log10(Math.max(s, 1e-10));
    }
    return DCT.map((baris) => baris.reduce((s, v, j) => s + v * logMel[j], 0));
  }

  // Delta regresi +-2 bingkai (rumus HTK), tepi diulang.
  function delta(seri) {
    const n = seri.length;
    const ambil = (t) => seri[Math.min(Math.max(t, 0), n - 1)];
    return seri.map((_, t) => ambil(t + 1).map((v, i) => (1 * (v - ambil(t - 1)[i]) + 2 * (ambil(t + 2)[i] - ambil(t - 2)[i])) / 10));
  }

  // YIN (de Cheveigne & Kawahara, 2002) pada satu bingkai. Mengembalikan Hz, atau NaN kalau tidak bersuara.
  function yin(f) {
    const tauMin = Math.floor(SR / F0_MAKS), tauMaks = Math.ceil(SR / F0_MIN);
    const W = N_FFT - tauMaks;
    const d = new Float64Array(tauMaks + 1);
    for (let tau = 1; tau <= tauMaks; tau++) {
      let s = 0;
      for (let i = 0; i < W; i++) {
        const e = f[i] - f[i + tau];
        s += e * e;
      }
      d[tau] = s;
    }
    const dn = new Float64Array(tauMaks + 1);
    dn[0] = 1;
    let jumlah = 0;
    for (let tau = 1; tau <= tauMaks; tau++) {
      jumlah += d[tau];
      dn[tau] = jumlah > 0 ? (d[tau] * tau) / jumlah : 1;
    }
    let tau = -1;
    for (let t = tauMin; t <= tauMaks; t++) {
      if (dn[t] < AMBANG_YIN) {
        while (t + 1 <= tauMaks && dn[t + 1] < dn[t]) t++;
        tau = t;
        break;
      }
    }
    if (tau < 0) return NaN;
    // Interpolasi parabola di sekitar minimum supaya nada tidak terkunci ke bilangan bulat sampel.
    let tauHalus = tau;
    if (tau > 1 && tau < tauMaks) {
      const a = dn[tau - 1], b = dn[tau], c = dn[tau + 1];
      const pembagi = a - 2 * b + c;
      if (pembagi !== 0) tauHalus = tau + (a - c) / (2 * pembagi);
    }
    return SR / tauHalus;
  }

  function rataSd(arr) {
    const n = arr.length;
    if (!n) return [NaN, NaN];
    const r = arr.reduce((s, v) => s + v, 0) / n;
    const v = arr.reduce((s, x) => s + (x - r) * (x - r), 0) / n;
    return [r, Math.sqrt(v)];
  }

  function rmsBingkai(f) {
    let s = 0;
    for (let i = 0; i < f.length; i++) s += f[i] * f[i];
    return Math.sqrt(s / f.length);
  }

  // Batas bagian yang dianalisis [mulai, akhir) setelah hening di awal dan akhir dibuang,
  // ditambah RMS bingkai terkeras supaya halaman bisa menolak rekaman yang terlalu pelan.
  function batasHening(y) {
    const fr = bingkai(y);
    const rms = fr.map(rmsBingkai);
    let maks = 0;
    for (const v of rms) if (v > maks) maks = v;
    if (!(maks > 0)) return [0, 0, 0];
    const batas = maks * Math.pow(10, HENING_DB / 20);
    let a = 0, b = rms.length - 1;
    while (a < b && rms[a] < batas) a++;
    while (b > a && rms[b] < batas) b--;
    return [Math.max(0, a * HOP - N_FFT / 2), Math.min(y.length, b * HOP + N_FFT / 2), maks];
  }

  // Rekaman dari HP bisa berisi beberapa meong. Pilih meong terkeras: mulai dari bingkai terkeras, melebar ke kiri
  // dan ke kanan sampai bertemu hening sepanjang JEDA_MEONG detik, lalu potong di tengah jeda itu.
  // Untuk rekaman berisi satu meong hasilnya seluruh rekaman, jadi data latih tidak berubah.
  function pilihMeong(y) {
    const rms = bingkai(y).map(rmsBingkai);
    let maks = 0, iMaks = 0;
    for (let i = 0; i < rms.length; i++) if (rms[i] > maks) { maks = rms[i]; iMaks = i; }
    if (!(maks > 0)) return [0, y.length];
    const batas = maks * Math.pow(10, HENING_DB / 20);
    const jeda = Math.ceil((JEDA_MEONG * SR) / HOP);
    let mulai = 0, akhir = y.length, sepi = 0;
    for (let i = iMaks; i >= 0; i--) {
      sepi = rms[i] < batas ? sepi + 1 : 0;
      if (sepi >= jeda) { mulai = (i + Math.floor(jeda / 2)) * HOP; break; }
    }
    sepi = 0;
    for (let i = iMaks; i < rms.length; i++) {
      sepi = rms[i] < batas ? sepi + 1 : 0;
      if (sepi >= jeda) { akhir = Math.min(y.length, (i - Math.floor(jeda / 2)) * HOP); break; }
    }
    return [mulai, akhir];
  }

  // Buang hening di awal dan akhir rekaman. Dipakai juga untuk data latih.
  function potongHening(y) {
    const [mulai, akhir] = batasHening(y);
    return y.subarray ? y.subarray(mulai, akhir) : y.slice(mulai, akhir);
  }

  function hitung(yMasuk, opsi = {}) {
    // opsi.tanpaPotong hanya untuk percobaan (membandingkan dengan file utuh), tidak dipakai demo.
    const y = opsi.tanpaPotong ? yMasuk : potongHening(yMasuk);
    const fr = bingkai(y);
    const daya = fr.map(spektrumDaya);
    const nama = [], nilai = [];
    const tambah = (n, v) => { nama.push(n); nilai.push(v); };

    tambah("durasi", y.length / SR);

    const c = daya.map(mfcc);
    const d1 = delta(c);
    for (const [awalan, seri] of [["mfcc", c], ["d1", d1]]) {
      for (let i = 0; i < N_MFCC; i++) {
        const [r, s] = rataSd(seri.map((b) => b[i]));
        tambah(`${awalan}${i}_rata`, r);
        tambah(`${awalan}${i}_sd`, s);
      }
    }

    const sentroid = [], lebar = [], rolloff = [], kerataan = [], zcr = [], rms = [];
    fr.forEach((f, t) => {
      const p = daya[t];
      const mag = p.map(Math.sqrt);
      const total = mag.reduce((s, v) => s + v, 0) || 1e-12;
      const cen = mag.reduce((s, v, k) => s + v * FREK[k], 0) / total;
      sentroid.push(cen);
      lebar.push(Math.sqrt(mag.reduce((s, v, k) => s + v * (FREK[k] - cen) ** 2, 0) / total));
      let kum = 0, k85 = 0;
      for (; k85 < mag.length; k85++) { kum += mag[k85]; if (kum >= 0.85 * total) break; }
      rolloff.push(FREK[Math.min(k85, mag.length - 1)]);
      let logS = 0, linS = 0;
      for (let k = 0; k < p.length; k++) { logS += Math.log(p[k] + 1e-10); linS += p[k] + 1e-10; }
      kerataan.push(Math.exp(logS / p.length) / (linS / p.length));
      let silang = 0;
      for (let i = 1; i < f.length; i++) if ((f[i] >= 0) !== (f[i - 1] >= 0)) silang++;
      zcr.push(silang / f.length);
      rms.push(rmsBingkai(f));
    });
    for (const [n, arr] of [["sentroid", sentroid], ["lebar_pita", lebar], ["rolloff", rolloff],
      ["kerataan", kerataan], ["zcr", zcr], ["rms", rms]]) {
      const [r, s] = rataSd(arr);
      tambah(`${n}_rata`, r);
      tambah(`${n}_sd`, s);
    }

    // Nada dasar hanya dari bingkai yang cukup keras (di atas -30 dB dari bingkai terkeras).
    let rmsMaks = 0;
    for (const v of rms) if (v > rmsMaks) rmsMaks = v;
    const batas = rmsMaks * Math.pow(10, HENING_DB / 20);
    const f0 = [];
    let jumlahKeras = 0;
    fr.forEach((f, t) => {
      if (rms[t] < batas) return;
      jumlahKeras++;
      const hz = yin(f);
      if (Number.isFinite(hz)) f0.push(hz);
    });
    const [f0r, f0s] = f0.length ? rataSd(f0) : [NaN, NaN];
    const f0min = f0.length ? Math.min(...f0) : NaN;
    const f0maks = f0.length ? Math.max(...f0) : NaN;
    let lereng = 0;
    if (f0.length > 2) {
      const n = f0.length, xr = (n - 1) / 2;
      let sxy = 0, sxx = 0;
      f0.forEach((v, i) => { sxy += (i - xr) * (v - f0r); sxx += (i - xr) * (i - xr); });
      lereng = sxy / sxx;
    }
    tambah("f0_rata", f0r);
    tambah("f0_sd", f0s);
    tambah("f0_min", f0min);
    tambah("f0_maks", f0maks);
    tambah("f0_rentang", f0maks - f0min);
    tambah("f0_lereng", lereng);
    tambah("porsi_bersuara", jumlahKeras ? f0.length / jumlahKeras : 0);
    return { nama, nilai, durasiAsli: yMasuk.length / SR };
  }

  const ekspor = { SR, hitung, potongHening, batasHening, pilihMeong };
  if (typeof module !== "undefined" && module.exports) module.exports = ekspor;
  else akar.FiturMeong = ekspor;
})(typeof globalThis !== "undefined" ? globalThis : this);
