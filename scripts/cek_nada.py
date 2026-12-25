"""Bandingkan nada rata-rata versi web (YIN di web/fitur.js) dengan pYIN librosa (scripts/ekstrak.py) pada meong yang sama."""
import numpy as np
import pandas as pd

a = pd.read_csv("data/fitur_akustik.csv")
w = pd.read_csv("data/fitur_web.csv")
m = a[["file", "f0_rata"]].merge(w[["file", "f0_rata"]], on="file", suffixes=("_pyin", "_web")).dropna()
r = m.f0_rata_web / m.f0_rata_pyin
print(f"{len(m)} meong dengan nada dari kedua cara, median rasio web/pyin {r.median():.3f}, korelasi {np.corrcoef(m.f0_rata_web, m.f0_rata_pyin)[0, 1]:.3f}")
print(f"cocok (rasio 0,9 sampai 1,1): {((r > 0.9) & (r < 1.1)).sum()}")
print(f"beda lebih dari 1,5 kali lipat: {(r > 1.5).sum()} lebih tinggi, {(r < 1 / 1.5).sum()} lebih rendah")
print(f"nada tidak terbaca: web {w.f0_rata.isna().sum()}, pyin {a.f0_rata.isna().sum()}")
