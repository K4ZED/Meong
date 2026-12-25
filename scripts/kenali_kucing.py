"""Cek apakah fitur akustik lebih mengenali KUCINGNYA daripada KONTEKS meongnya.

  1. Tebak kucing mana (21 kucing), split acak 5 lipatan.
  2. Tebak ras pada kucing baru (tinggalkan satu kucing).
     Hati-hati: semua 10 Maine Coon milik pemilik yang sama (SIM01), jadi ras sama dengan pemilik.

    .venv/bin/python scripts/kenali_kucing.py
"""
import warnings

import pandas as pd
from sklearn.metrics import accuracy_score, balanced_accuracy_score
from sklearn.model_selection import LeaveOneGroupOut, StratifiedKFold, cross_val_predict
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler
from sklearn.svm import SVC

warnings.filterwarnings("ignore")

d = pd.read_csv("data/daftar.csv")
X = pd.read_csv("data/fitur_akustik.csv").drop(columns="file")
X = X.fillna(X.median()).to_numpy()

y = d["kucing"].to_numpy()
p = cross_val_predict(make_pipeline(StandardScaler(), SVC(C=3, class_weight="balanced")), X, y,
                      cv=StratifiedKFold(5, shuffle=True, random_state=321))
print(f"tebak kucing (21, acak): akurasi {accuracy_score(y, p):.3f}, seimbang {balanced_accuracy_score(y, p):.3f}, tebak asal {1 / 21:.3f}")

y = d["ras"].to_numpy()
p = cross_val_predict(make_pipeline(StandardScaler(), SVC(C=1, class_weight="balanced")), X, y,
                      cv=LeaveOneGroupOut(), groups=d["kucing"])
print(f"tebak ras (kucing baru): akurasi {accuracy_score(y, p):.3f}, seimbang {balanced_accuracy_score(y, p):.3f}")
print("pemilik semua Maine Coon:", sorted(d.loc[d["ras"] == "MC", "pemilik"].unique()))
