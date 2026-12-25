"""Bandingkan kelompok fitur dan model dengan tiga cara membagi data.

  acak    : 5 lipatan bertingkat acak. Meong kucing yang sama bisa ada di data latih dan uji (terlalu optimis).
  kucing  : tinggalkan satu kucing (21 lipatan). Model diuji pada kucing yang tidak pernah didengarnya.
  pemilik : tinggalkan satu pemilik (12 lipatan). Kucing dan ruangan pemilik itu sama-sama baru.

Metrik utama akurasi seimbang (rata-rata recall tiap konteks), karena konteks tidak seimbang
(isolasi 221, disikat 127, menunggu makan 92). Menebak "isolasi" terus memberi akurasi 50,2%
tapi akurasi seimbang hanya 33,3%.

    .venv/bin/python scripts/evaluasi.py --fitur akustik,skor,embed --model logreg,rf,svm,lgbm
"""
import argparse
import os
import warnings

import numpy as np
import pandas as pd
from lightgbm import LGBMClassifier
from sklearn.base import clone
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, balanced_accuracy_score, f1_score
from sklearn.model_selection import LeaveOneGroupOut, StratifiedKFold
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

warnings.filterwarnings("ignore")
ACAK = 321

MODEL = {
    "logreg": make_pipeline(StandardScaler(), LogisticRegression(C=0.1, max_iter=5000, class_weight="balanced")),
    "svm": make_pipeline(StandardScaler(), SVC(C=1.0, class_weight="balanced")),
    "rf": RandomForestClassifier(n_estimators=500, class_weight="balanced", random_state=ACAK, n_jobs=-1),
    "lgbm": LGBMClassifier(n_estimators=300, learning_rate=0.05, num_leaves=15, min_child_samples=5,
                           class_weight="balanced", random_state=ACAK, verbose=-1),
}


def muat(fitur, kolom=None, normal_kucing=False):
    d = pd.read_csv("data/daftar.csv")
    X = []
    for f in fitur:
        x = pd.read_csv(f"data/fitur_{f}.csv")
        assert (x["file"] == d["file"]).all()
        X.append(x.drop(columns="file").add_prefix(f"{f}_"))
    X = pd.concat(X, axis=1)
    if kolom:
        X = X.filter(regex=kolom)
    X = X.fillna(X.median())
    if normal_kucing:
        # Tiap fitur dijadikan skor-z terhadap semua meong kucing itu sendiri (tanpa label konteks).
        # Di demo artinya: rekam beberapa meong kucingmu dulu sebagai kalibrasi.
        g = X.groupby(d["kucing"])
        X = ((X - g.transform("mean")) / (g.transform("std") + 1e-6)).fillna(0)
    return d, X.to_numpy()


def pembagian(d, skema):
    y = d["konteks"].to_numpy()
    if skema == "acak":
        return list(StratifiedKFold(5, shuffle=True, random_state=ACAK).split(d, y))
    return list(LeaveOneGroupOut().split(d, y, groups=d[skema]))


def nilai(y, p):
    return dict(akurasi=accuracy_score(y, p), akurasi_seimbang=balanced_accuracy_score(y, p), f1_makro=f1_score(y, p, average="macro"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fitur", default="akustik,skor,embed")
    ap.add_argument("--model", default="logreg,svm,rf,lgbm")
    ap.add_argument("--skema", default="acak,kucing,pemilik")
    ap.add_argument("--nama", default="dasar")
    ap.add_argument("--kolom", default=None, help="regex nama kolom fitur yang dipakai, misalnya 'f0_|durasi'")
    ap.add_argument("--normal-kucing", action="store_true")
    a = ap.parse_args()
    os.makedirs("hasil", exist_ok=True)
    baris = []
    for gabungan in a.fitur.split(","):
        d, X = muat(gabungan.split("+"), a.kolom, a.normal_kucing)
        y = d["konteks"].to_numpy()
        for m in a.model.split(","):
            for skema in a.skema.split(","):
                pred = np.empty(len(y), dtype=object)
                for latih, uji in pembagian(d, skema):
                    clf = clone(MODEL[m]).fit(X[latih], y[latih])
                    pred[uji] = clf.predict(X[uji])
                r = dict(nama=a.nama, fitur=gabungan, model=m, skema=skema, n_fitur=X.shape[1], **nilai(y, pred))
                baris.append(r)
                print(f"{gabungan:16s} {m:7s} {skema:8s} akurasi {r['akurasi']:.3f}  seimbang {r['akurasi_seimbang']:.3f}  f1 {r['f1_makro']:.3f}")
                pd.DataFrame({"file": d["file"], "kucing": d["kucing"], "pemilik": d["pemilik"], "benar": y, "tebak": pred}).to_csv(
                    f"hasil/pred_{a.nama}_{gabungan}_{m}_{skema}.csv", index=False)
    log = "hasil/eksperimen.csv"
    pd.DataFrame(baris).to_csv(log, mode="a", header=not os.path.exists(log), index=False)


if __name__ == "__main__":
    main()
