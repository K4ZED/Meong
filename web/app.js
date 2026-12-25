// Halaman penerjemah meong: rekam, pilih file, atau contoh, lalu tampilkan tebakan dan ciri meong.
(function () {
  "use strict";

  const SR = 8000;
  const MAKS_REKAM = 6; // detik, rekaman berhenti sendiri
  const MAKS_ANALISIS = 8; // detik setelah hening dibuang
  const MAKS_FILE = 60; // detik file mentah
  const MIN_ANALISIS = 0.2; // detik; lebih pendek dari ini dianggap tidak ada meong
  const MIN_KERAS = 0.001; // RMS bingkai terkeras; meong terpelan di data latih 0,0029
  const AKURASI_KUCING_BARU = "47,8%"; // scripts/evaluasi_peluang.py, tinggalkan satu kucing
  const NAMA = { F: "Menunggu makan", B: "Disikat", I: "Sendirian di tempat asing" };
  const NAMA_KECIL = { F: "menunggu makan", B: "disikat", I: "sendirian" };
  const URUTAN = ["F", "B", "I"];

  const $ = (id) => document.getElementById(id);
  const panggung = $("panggung"), layar = $("layar"), layarJudul = $("layar-judul"), layarIsi = $("layar-isi");
  const kanvas = $("gelombang"), ctx2d = kanvas.getContext("2d");
  const tombolRekam = $("tombol-rekam"), pilihFile = $("pilih-file"), kabar = $("kabar");
  const tombolContoh = Array.from(document.querySelectorAll("[data-contoh]"));
  const tebakan = $("tebakan"), yakin = $("yakin"), daftarPeluang = $("peluang"), ciri = $("ciri");
  const pemutar = $("pemutar"), putar = $("putar");

  let model = null;
  let rekaman = null; // { ac, stream, node, potongan, panjang, sr, mulai, jam }
  let urlPutar = null;
  let terakhir = null; // gambar terakhir, untuk digambar ulang saat ukuran layar berubah

  const angka = (v, d = 2) => v.toLocaleString("id-ID", { minimumFractionDigits: 0, maximumFractionDigits: d });
  const persen = (v) => `${Math.round(v * 100)}%`;
  const warna = (nama) => getComputedStyle(document.documentElement).getPropertyValue(nama).trim();

  function keadaan(k, judul, isi) {
    panggung.dataset.keadaan = k;
    layar.hidden = k === "hasil";
    if (judul !== undefined) layarJudul.textContent = judul;
    if (isi !== undefined) layarIsi.textContent = isi;
  }

  function kunci(terkunci, kecualiRekam = false) {
    if (!kecualiRekam) tombolRekam.disabled = terkunci;
    pilihFile.disabled = terkunci;
    tombolContoh.forEach((t) => { t.disabled = terkunci; });
  }

  function beriKabar(teks, galat = false) {
    kabar.textContent = teks;
    kabar.classList.toggle("galat", galat);
  }

  function galat(judul, isi) {
    keadaan("galat", judul, isi);
    beriKabar(isi, true);
    bersihkanHasil();
  }

  function bersihkanHasil() {
    tebakan.textContent = "Belum ada";
    tebakan.classList.add("redup");
    yakin.textContent = "Rekam, pilih file, atau coba contoh untuk mulai.";
    daftarPeluang.innerHTML = '<li class="kosong">Belum ada tebakan.</li>';
    ciri.innerHTML = '<p class="kosong">Muncul setelah ada meong yang dianalisis.</p>';
  }

  // Resolusi kanvas mengikuti ukuran tampilnya supaya garis tetap tajam di HP maupun layar lebar.
  function ukurKanvas() {
    const r = kanvas.getBoundingClientRect(), dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    if (kanvas.width !== w || kanvas.height !== h) { kanvas.width = w; kanvas.height = h; }
  }

  // Grafik gelombang: tiap kolom piksel menggambar nilai terkecil sampai terbesar di potongannya.
  function gambar(y, batas, warnaUtama) {
    terakhir = [y, batas, warnaUtama];
    ukurKanvas();
    const w = kanvas.width, h = kanvas.height;
    ctx2d.clearRect(0, 0, w, h);
    if (!y.length) return;
    let puncak = 0;
    for (let i = 0; i < y.length; i++) puncak = Math.max(puncak, Math.abs(y[i]));
    const skala = puncak > 0 ? (h * 0.42) / puncak : 0;
    const [a, b] = batas || [0, y.length];
    const redup = warna("--redup"), terang = warnaUtama || warna("--teks");
    for (let x = 0; x < w; x++) {
      const i0 = Math.floor((x * y.length) / w), i1 = Math.max(i0 + 1, Math.floor(((x + 1) * y.length) / w));
      let lo = 0, hi = 0;
      for (let i = i0; i < i1 && i < y.length; i++) { if (y[i] < lo) lo = y[i]; if (y[i] > hi) hi = y[i]; }
      const tengah = (i0 + i1) / 2;
      ctx2d.fillStyle = tengah >= a && tengah < b ? terang : redup;
      ctx2d.fillRect(x, h / 2 - hi * skala, 1, Math.max(1, (hi - lo) * skala));
    }
  }

  function tampilkan(y, sumber) {
    if (y.length / SR > MAKS_FILE) return galat("Suara terlalu panjang", `Pilih rekaman paling lama ${MAKS_FILE} detik yang berisi satu meong.`);
    // Kalau ada beberapa meong, yang dianalisis hanya yang terkeras. Untuk satu meong, seluruh rekaman dipakai.
    const [m0, m1] = FiturMeong.pilihMeong(y);
    const potong = y.subarray(m0, m1);
    const [a0, b0, keras] = FiturMeong.batasHening(potong);
    const a = m0 + a0, b = m0 + b0, durasi = (b - a) / SR;
    const [ya, yb] = FiturMeong.batasHening(y);
    const beberapa = ya < m0 || yb > m1; // masih ada suara keras di luar meong yang dipilih
    if (keras < MIN_KERAS || durasi < MIN_ANALISIS) return galat("Tidak ada meong yang terdengar", "Suaranya terlalu pendek atau terlalu pelan. Coba rekam lebih dekat ke kucing.");
    if (durasi > MAKS_ANALISIS) return galat("Suaranya terlalu panjang", `Setelah hening dibuang masih ${angka(durasi, 1)} detik. Potong jadi satu meong, paling lama ${MAKS_ANALISIS} detik.`);

    const f = FiturMeong.hitung(potong);
    const nilai = Object.fromEntries(f.nama.map((n, i) => [n, f.nilai[i]]));
    const p = ModelMeong.peluang(model, model.kolom.map((k) => nilai[k]));
    const peluang = Object.fromEntries(model.kelas.map((k, i) => [k, p[i]]));
    const teratas = URUTAN.reduce((x, k) => (peluang[k] > peluang[x] ? k : x), URUTAN[0]);

    gambar(y, [a, b]);
    keadaan("hasil");
    tebakan.textContent = NAMA[teratas];
    tebakan.classList.remove("redup");
    yakin.textContent = `Peluang ${persen(peluang[teratas])}. Pada kucing yang tidak ikut dilatih, tebakan benar rata-rata ${AKURASI_KUCING_BARU} per situasi.`;

    daftarPeluang.innerHTML = "";
    for (const k of URUTAN) {
      const li = document.createElement("li");
      if (k === teratas) li.className = "teratas";
      li.innerHTML = `<span class="p-nama"></span><span class="p-angka"></span><span class="p-batang" aria-hidden="true"><span></span></span>`;
      li.querySelector(".p-nama").textContent = NAMA[k];
      li.querySelector(".p-angka").textContent = persen(peluang[k]);
      li.querySelector(".p-batang span").style.width = `${(peluang[k] * 100).toFixed(1)}%`;
      daftarPeluang.appendChild(li);
    }

    const banding = (fitur, satuan, d) => URUTAN.map((k) => `${NAMA_KECIL[k]} ${angka(model.penjelas[fitur][k], d)}`).join(", ") + ` ${satuan}`;
    const nada = Number.isFinite(nilai.f0_rata) ? `${angka(nilai.f0_rata, 0)} Hz` : "tidak terbaca";
    ciri.innerHTML = `<dl>
      <div><dt>Panjang meong</dt><dd><strong>${angka(nilai.durasi, 2)} detik</strong>
        <span class="banding">Median data latih: ${banding("durasi", "detik", 2)}</span></dd></div>
      <div><dt>Nada rata-rata</dt><dd><strong>${nada}</strong>
        <span class="banding">Median data latih: ${banding("f0_rata", "Hz", 0)}</span></dd></div></dl>`;

    const catatanNada = Number.isFinite(nilai.f0_rata) ? "" : " Nada tidak terbaca, jadi mungkin ini bukan meong atau terlalu pelan.";
    const catatanPilih = beberapa ? " Ada lebih dari satu suara, jadi yang dianalisis hanya yang terkeras (bagian terang)." : "";
    beriKabar(`${sumber}: ${angka(durasi, 2)} detik dianalisis.${catatanPilih}${catatanNada}`);
  }

  // WAV PCM 16-bit dibaca langsung, dengan cara yang sama seperti data latih dibaca (nilai / 32768).
  // decodeAudioData di Chrome sedikit mengubah sampel walau laju sampelnya sudah 8 kHz.
  function bacaWav(buffer) {
    const v = new DataView(buffer);
    const kata = (o) => String.fromCharCode(v.getUint8(o), v.getUint8(o + 1), v.getUint8(o + 2), v.getUint8(o + 3));
    if (buffer.byteLength < 12 || kata(0) !== "RIFF" || kata(8) !== "WAVE") return null;
    let fmt = null;
    for (let o = 12; o + 8 <= buffer.byteLength; ) {
      const id = kata(o), n = v.getUint32(o + 4, true);
      if (id === "fmt ") fmt = { format: v.getUint16(o + 8, true), kanal: v.getUint16(o + 10, true), sr: v.getUint32(o + 12, true), bit: v.getUint16(o + 22, true) };
      if (id === "data") {
        if (!fmt || fmt.format !== 1 || fmt.bit !== 16 || fmt.kanal < 1) return null;
        const jumlah = Math.floor(Math.min(n, buffer.byteLength - o - 8) / (2 * fmt.kanal));
        const y = new Float32Array(jumlah);
        for (let i = 0; i < jumlah; i++) {
          let t = 0;
          for (let c = 0; c < fmt.kanal; c++) t += v.getInt16(o + 8 + 2 * (i * fmt.kanal + c), true) / 32768;
          y[i] = t / fmt.kanal;
        }
        return { y, sr: fmt.sr };
      }
      o += 8 + n + (n % 2);
    }
    return null;
  }

  // Ubah suara ke 8 kHz dan satu kanal, sama dengan data latih.
  async function dekode(buffer) {
    const wav = bacaWav(buffer);
    if (wav) return keSr(wav.y, wav.sr);
    const off = new OfflineAudioContext(1, 1, SR);
    const ab = await off.decodeAudioData(buffer);
    const n = ab.length, k = ab.numberOfChannels;
    const y = new Float32Array(n);
    for (let c = 0; c < k; c++) {
      const d = ab.getChannelData(c);
      for (let i = 0; i < n; i++) y[i] += d[i] / k;
    }
    return y;
  }

  async function keSr(data, srAsal) {
    if (srAsal === SR) return data;
    const off = new OfflineAudioContext(1, Math.ceil((data.length * SR) / srAsal), SR);
    const buf = off.createBuffer(1, data.length, srAsal);
    buf.copyToChannel(data, 0);
    const sumber = off.createBufferSource();
    sumber.buffer = buf;
    sumber.connect(off.destination);
    sumber.start();
    return (await off.startRendering()).getChannelData(0);
  }

  function wav(data, sr) {
    const b = new DataView(new ArrayBuffer(44 + data.length * 2));
    const tulis = (o, s) => { for (let i = 0; i < s.length; i++) b.setUint8(o + i, s.charCodeAt(i)); };
    tulis(0, "RIFF"); b.setUint32(4, 36 + data.length * 2, true); tulis(8, "WAVE"); tulis(12, "fmt ");
    b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, sr, true);
    b.setUint32(28, sr * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); tulis(36, "data");
    b.setUint32(40, data.length * 2, true);
    for (let i = 0; i < data.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, data[i])) * 0x7fff, true);
    return new Blob([b], { type: "audio/wav" });
  }

  function pasangPutar(url, milikSendiri) {
    if (urlPutar) URL.revokeObjectURL(urlPutar);
    urlPutar = milikSendiri ? url : null;
    putar.src = url;
    pemutar.hidden = false;
  }

  async function olahBuffer(buffer, sumber) {
    bersihkanHasil();
    keadaan("memuat", "Menganalisis", "Sebentar, suara sedang diubah jadi angka.");
    kunci(true);
    try {
      const y = await dekode(buffer);
      tampilkan(y, sumber);
    } catch (e) {
      console.warn(e);
      galat("File tidak bisa dibaca", "Pastikan file berisi suara (misalnya WAV, MP3, M4A, atau OGG).");
    } finally {
      kunci(false);
    }
  }

  // Rekam dari mikrofon. Mikrofon hanya menyala setelah tombol ditekan, dan dimatikan begitu rekaman berhenti.
  async function mulaiRekam() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.AudioWorkletNode) {
      return galat("Browser ini tidak bisa merekam", "Coba Chrome, Edge, atau Firefox terbaru, atau pakai Pilih file suara.");
    }
    kunci(true, true);
    tombolRekam.disabled = true;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
    } catch (e) {
      kunci(false);
      const pesan = {
        NotAllowedError: ["Izin mikrofon ditolak", "Izinkan mikrofon untuk situs ini di pengaturan browser, lalu tekan Rekam meong lagi."],
        NotFoundError: ["Mikrofon tidak ditemukan", "Sambungkan mikrofon, atau pakai Pilih file suara."],
        NotReadableError: ["Mikrofon sedang dipakai", "Tutup aplikasi lain yang memakai mikrofon, lalu coba lagi."],
      }[e.name] || ["Mikrofon tidak bisa dibuka", "Coba muat ulang halaman, atau pakai Pilih file suara."];
      return galat(pesan[0], pesan[1]);
    }
    try {
      const ac = new AudioContext();
      await ac.audioWorklet.addModule("perekam.js");
      const sumber = ac.createMediaStreamSource(stream);
      const node = new AudioWorkletNode(ac, "perekam");
      const bisu = ac.createGain();
      bisu.gain.value = 0;
      sumber.connect(node);
      node.connect(bisu);
      bisu.connect(ac.destination);
      rekaman = { ac, stream, node, potongan: [], panjang: 0, sr: ac.sampleRate, mulai: performance.now() };
      node.port.onmessage = (e) => { rekaman.potongan.push(e.data); rekaman.panjang += e.data.length; };
      rekaman.jam = setInterval(detikRekam, 100);
      bersihkanHasil();
      yakin.textContent = "Sedang merekam. Tebakan muncul setelah rekaman berhenti.";
      pemutar.hidden = true;
      putar.removeAttribute("src");
      keadaan("merekam", "Mendengarkan", "Dekatkan HP ke kucing. Tekan Berhenti setelah ia mengeong.");
      beriKabar(`Merekam 0 dari ${MAKS_REKAM} detik.`);
      tombolRekam.textContent = "Berhenti";
      tombolRekam.disabled = false;
    } catch (e) {
      console.warn(e);
      stream.getTracks().forEach((t) => t.stop());
      kunci(false);
      galat("Perekam tidak bisa dimulai", "Coba muat ulang halaman, atau pakai Pilih file suara.");
    }
  }

  function gabungPotongan(r) {
    const y = new Float32Array(r.panjang);
    let o = 0;
    for (const p of r.potongan) { y.set(p, o); o += p.length; }
    return y;
  }

  // Selama merekam, grafik digambar langsung dengan warna aksen dan hitungan detik tampil di bawahnya.
  function detikRekam() {
    const detik = Math.min((performance.now() - rekaman.mulai) / 1000, MAKS_REKAM);
    beriKabar(`Merekam ${angka(detik, 1)} dari ${MAKS_REKAM} detik.`);
    if (rekaman.panjang > 0) {
      layar.hidden = true;
      gambar(gabungPotongan(rekaman), null, warna("--aksen"));
    }
    if (detik >= MAKS_REKAM) berhentiRekam();
  }

  async function berhentiRekam() {
    if (!rekaman) return;
    const r = rekaman;
    rekaman = null;
    clearInterval(r.jam);
    r.stream.getTracks().forEach((t) => t.stop());
    r.node.port.onmessage = null;
    tombolRekam.textContent = "Rekam meong";
    tombolRekam.disabled = true;
    const asli = gabungPotongan(r);
    await r.ac.close();
    keadaan("memuat", "Menganalisis", "Sebentar, suara sedang diubah jadi angka.");
    try {
      pasangPutar(URL.createObjectURL(wav(asli, r.sr)), true);
      const y = await keSr(asli, r.sr);
      tampilkan(y, "Rekaman");
    } catch (e) {
      console.warn(e);
      galat("Rekaman tidak bisa dianalisis", "Coba rekam sekali lagi.");
    } finally {
      kunci(false);
    }
  }

  new ResizeObserver(() => { if (terakhir && panggung.dataset.keadaan !== "galat") gambar(...terakhir); }).observe(kanvas);

  tombolRekam.addEventListener("click", () => (rekaman ? berhentiRekam() : mulaiRekam()));

  pilihFile.addEventListener("change", async () => {
    const file = pilihFile.files && pilihFile.files[0];
    if (!file) return;
    pilihFile.value = ""; // supaya file yang sama bisa dipilih lagi
    pasangPutar(URL.createObjectURL(file), true);
    await olahBuffer(await file.arrayBuffer(), file.name);
  });

  tombolContoh.forEach((t) => t.addEventListener("click", async () => {
    const url = `contoh/${t.dataset.contoh}.wav`;
    kunci(true);
    try {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      pasangPutar(url, false);
      await olahBuffer(await r.arrayBuffer(), `Contoh "${t.textContent}"`);
    } catch (e) {
      console.warn(e);
      kunci(false);
      galat("Contoh gagal dimuat", "Periksa koneksi, lalu coba lagi.");
    }
  }));

  // Model dimuat sekali. Sebelum siap, semua tombol dikunci dan layar menunjukkan keadaan memuat.
  kunci(true);
  keadaan("memuat", "Memuat model", "Sekitar 400 KB, hanya sekali.");
  fetch("model.json")
    .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
    .then((m) => {
      model = ModelMeong.siapkan(m);
      kunci(false);
      keadaan("diam", "Belum ada suara", "Suara diolah di browser ini dan tidak dikirim ke mana pun.");
    })
    .catch((e) => {
      console.warn(e);
      galat("Model gagal dimuat", "Muat ulang halaman. Kalau tetap gagal, file model.json tidak terbaca dari server.");
      kunci(true);
    });
})();
