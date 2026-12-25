// SVM (kernel RBF) dengan peluang terkalibrasi, mengikuti cara libsvm yang dipakai scikit-learn:
// satu lawan satu untuk tiap pasangan kelas, kalibrasi Platt per pasangan,
// lalu penggabungan pasangan (Wu, Lin dan Weng 2004, metode 2).
(function (akar) {
  "use strict";

  function siapkan(m) {
    // Indeks awal vektor pendukung tiap kelas.
    const awal = [0];
    for (let i = 0; i < m.n_pendukung.length; i++) awal.push(awal[i] + m.n_pendukung[i]);
    return { ...m, awal };
  }

  function standar(m, fitur) {
    return fitur.map((v, j) => {
      const isi = v === null || !Number.isFinite(v) ? m.median[j] : v;
      return (isi - m.rata[j]) / m.skala[j];
    });
  }

  function sigmoidPlatt(f, A, B) {
    const fApB = f * A + B;
    return fApB >= 0 ? Math.exp(-fApB) / (1 + Math.exp(-fApB)) : 1 / (1 + Math.exp(fApB));
  }

  // Wu, Lin, Weng (2004) metode 2, sama dengan multiclass_probability di libsvm.
  function gabungPasangan(r, k) {
    const Q = Array.from({ length: k }, () => new Float64Array(k));
    const p = new Float64Array(k).fill(1 / k);
    const Qp = new Float64Array(k);
    for (let t = 0; t < k; t++) {
      for (let j = 0; j < k; j++) {
        if (j === t) continue;
        Q[t][t] += r[j][t] * r[j][t];
        Q[t][j] = -r[j][t] * r[t][j];
      }
    }
    const eps = 0.005 / k;
    for (let iter = 0; iter < Math.max(100, k); iter++) {
      let pQp = 0;
      for (let t = 0; t < k; t++) {
        Qp[t] = 0;
        for (let j = 0; j < k; j++) Qp[t] += Q[t][j] * p[j];
        pQp += p[t] * Qp[t];
      }
      let galatMaks = 0;
      for (let t = 0; t < k; t++) galatMaks = Math.max(galatMaks, Math.abs(Qp[t] - pQp));
      if (galatMaks < eps) break;
      for (let t = 0; t < k; t++) {
        const diff = (-Qp[t] + pQp) / Q[t][t];
        p[t] += diff;
        pQp = (pQp + diff * (diff * Q[t][t] + 2 * Qp[t])) / (1 + diff) / (1 + diff);
        for (let j = 0; j < k; j++) {
          Qp[j] = (Qp[j] + diff * Q[t][j]) / (1 + diff);
          p[j] /= 1 + diff;
        }
      }
    }
    return Array.from(p);
  }

  function peluang(m, fitur) {
    const x = standar(m, fitur);
    const sv = m.vektor_pendukung;
    const kern = sv.map((v) => {
      let s = 0;
      for (let j = 0; j < v.length; j++) { const e = v[j] - x[j]; s += e * e; }
      return Math.exp(-m.gamma * s);
    });
    const k = m.kelas.length;
    const r = Array.from({ length: k }, () => new Float64Array(k));
    let pasangan = 0;
    for (let i = 0; i < k; i++) {
      for (let j = i + 1; j < k; j++) {
        let f = m.intersep[pasangan];
        for (let s = m.awal[i]; s < m.awal[i + 1]; s++) f += m.koef[j - 1][s] * kern[s];
        for (let s = m.awal[j]; s < m.awal[j + 1]; s++) f += m.koef[i][s] * kern[s];
        // Tanda dicek terhadap predict_proba scikit-learn (scripts/cek_model_js.mjs): f langsung, tanpa dibalik.
        const pij = sigmoidPlatt(f, m.probA[pasangan], m.probB[pasangan]);
        const batas = 1e-7;
        r[i][j] = Math.min(Math.max(pij, batas), 1 - batas);
        r[j][i] = 1 - r[i][j];
        pasangan++;
      }
    }
    return gabungPasangan(r, k);
  }

  const ekspor = { siapkan, peluang };
  if (typeof module !== "undefined" && module.exports) module.exports = ekspor;
  else akar.ModelMeong = ekspor;
})(typeof globalThis !== "undefined" ? globalThis : this);
