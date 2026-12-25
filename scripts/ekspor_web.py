"""Latih model demo (SVM pada fitur web) dengan semua 440 meong, lalu simpan ke web/model.json.

Isi JSON: urutan kolom, median pengisi nilai kosong, skala standar, vektor pendukung SVM, koefisien,
parameter kalibrasi peluang (Platt), dan median beberapa fitur per konteks untuk penjelasan di halaman.
Juga menyimpan 60 contoh uji (fitur mentah + peluang dari scikit-learn) ke data/contoh_uji.json,
supaya scripts/cek_model_js.mjs bisa memastikan hasil JavaScript sama dengan Python.
"""
import json

import numpy as np
import pandas as pd
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

ACAK = 321
KONTEKS = {"B": "disikat", "F": "menunggu makan", "I": "sendirian di tempat asing"}


def main():
    d = pd.read_csv("data/daftar.csv")
    x = pd.read_csv("data/fitur_web.csv")
    assert (x["file"] == d["file"]).all()
    x = x.drop(columns="file")
    median = x.median()
    X = x.fillna(median).to_numpy()
    y = d["konteks"].to_numpy()

    model = make_pipeline(StandardScaler(), SVC(C=1.0, class_weight="balanced", probability=True, random_state=ACAK))
    model.fit(X, y)
    skala, svm = model[0], model[1]

    penjelas = {}
    for k in ["durasi", "f0_rata", "rms_rata"]:
        penjelas[k] = {c: float(x.loc[y == c, k].median()) for c in svm.classes_}

    hasil = {
        "versi": "web_v1",
        "kolom": list(x.columns),
        "median": [float(v) for v in median],
        "rata": skala.mean_.tolist(),
        "skala": skala.scale_.tolist(),
        "gamma": float(svm._gamma),
        "kelas": svm.classes_.tolist(),
        "nama_kelas": [KONTEKS[c] for c in svm.classes_],
        "vektor_pendukung": np.round(svm.support_vectors_, 7).tolist(),
        "koef": np.round(svm.dual_coef_, 9).tolist(),
        "intersep": svm.intercept_.tolist(),
        "n_pendukung": svm.n_support_.tolist(),
        "probA": svm.probA_.tolist(),
        "probB": svm.probB_.tolist(),
        "penjelas": penjelas,
    }
    with open("web/model.json", "w") as f:
        json.dump(hasil, f, separators=(",", ":"))

    rng = np.random.default_rng(ACAK)
    pilih = rng.choice(len(x), 60, replace=False)
    contoh = {
        "fitur": [[None if np.isnan(v) else float(v) for v in x.iloc[i]] for i in pilih],
        "peluang": model.predict_proba(X[pilih]).tolist(),
        "tebakan": model.predict(X[pilih]).tolist(),
    }
    with open("data/contoh_uji.json", "w") as f:
        json.dump(contoh, f)
    print(f"{len(svm.support_vectors_)} vektor pendukung, gamma {svm._gamma:.5f}, kelas {list(svm.classes_)}")
    print("median penjelas:", json.dumps(penjelas, indent=1))


if __name__ == "__main__":
    main()
