"""Akurasi model demo kalau tebakan = situasi dengan peluang tertinggi (seperti di halaman), bukan SVC.predict.

Cara uji sama dengan evaluasi.py: tinggalkan satu kucing dan tinggalkan satu pemilik.
"""
import warnings

import numpy as np
import pandas as pd
from sklearn.metrics import accuracy_score, balanced_accuracy_score
from sklearn.model_selection import LeaveOneGroupOut
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

warnings.filterwarnings("ignore", category=FutureWarning)
d = pd.read_csv("data/daftar.csv")
x = pd.read_csv("data/fitur_web.csv").drop(columns="file")
X = x.fillna(x.median()).to_numpy()
y = d["konteks"].to_numpy()
for skema in ["kucing", "pemilik"]:
    tebak_p, tebak_svm = np.empty(len(y), dtype=object), np.empty(len(y), dtype=object)
    for latih, uji in LeaveOneGroupOut().split(X, y, groups=d[skema]):
        m = make_pipeline(StandardScaler(), SVC(C=1.0, class_weight="balanced", probability=True, random_state=321))
        m.fit(X[latih], y[latih])
        tebak_p[uji] = m.classes_[m.predict_proba(X[uji]).argmax(axis=1)]
        tebak_svm[uji] = m.predict(X[uji])
    print(f"{skema}: peluang tertinggi akurasi {accuracy_score(y, tebak_p):.3f} seimbang {balanced_accuracy_score(y, tebak_p):.3f}"
          f" | SVC.predict seimbang {balanced_accuracy_score(y, tebak_svm):.3f}"
          f" | sama {np.mean(tebak_p == tebak_svm):.1%}")
