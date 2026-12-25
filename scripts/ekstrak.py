"""Ekstraksi fitur dari 440 meong CatMeows.

Tiga kelompok fitur per rekaman:
  akustik : MFCC 20 + delta + delta-delta (rata-rata, simpangan), ciri spektrum, nada dasar (pyin), durasi.
  skor    : 521 skor kelas YAMNet lewat MediaPipe AudioClassifier (rata-rata dan maksimum antarbingkai).
            Ini yang bisa dihitung sama persis di browser dengan @mediapipe/tasks-audio.
  embed   : 1024 angka lapisan embedding YAMNet (tensor layer28/reduce_mean) lewat LiteRT,
            dengan pembingkaian yang sama dengan MediaPipe (bingkai 0,975 detik tanpa tumpang tindih).

    .venv/bin/python scripts/ekstrak.py
"""
import numpy as np
import pandas as pd
import librosa
import soundfile as sf
from scipy.signal import resample_poly
from ai_edge_litert.interpreter import Interpreter
from mediapipe.tasks import python as mp
from mediapipe.tasks.python import audio
from mediapipe.tasks.python.components.containers import audio_data as ad

MODEL = "models/yamnet.tflite"
SR_YAMNET, BINGKAI = 16000, 15600
TENSOR_EMBED = "tower0/network/layer28/reduce_mean"


def akustik(y, sr):
    f = {"durasi": len(y) / sr}
    mfcc = librosa.feature.mfcc(y=y, sr=sr, n_mfcc=20, n_fft=512, hop_length=128)
    for nama, m in (("mfcc", mfcc), ("d1", librosa.feature.delta(mfcc)), ("d2", librosa.feature.delta(mfcc, order=2))):
        for i, baris in enumerate(m):
            f[f"{nama}{i}_rata"], f[f"{nama}{i}_sd"] = baris.mean(), baris.std()
    S = np.abs(librosa.stft(y, n_fft=512, hop_length=128))
    ciri = {
        "sentroid": librosa.feature.spectral_centroid(S=S, sr=sr)[0],
        "lebar_pita": librosa.feature.spectral_bandwidth(S=S, sr=sr)[0],
        "rolloff": librosa.feature.spectral_rolloff(S=S, sr=sr)[0],
        "kerataan": librosa.feature.spectral_flatness(S=S)[0],
        "zcr": librosa.feature.zero_crossing_rate(y, frame_length=512, hop_length=128)[0],
        "rms": librosa.feature.rms(S=S, frame_length=512)[0],
    }
    for k, v in ciri.items():
        f[f"{k}_rata"], f[f"{k}_sd"] = v.mean(), v.std()
    for i, baris in enumerate(librosa.feature.spectral_contrast(S=S, sr=sr, n_bands=4, fmin=150)):
        f[f"kontras{i}"] = baris.mean()
    f0, bersuara, _ = librosa.pyin(y, fmin=150, fmax=2000, sr=sr, frame_length=1024, hop_length=128)
    f0 = f0[bersuara] if bersuara.any() else np.array([np.nan])
    f["f0_rata"], f["f0_sd"] = np.nanmean(f0), np.nanstd(f0)
    f["f0_min"], f["f0_maks"] = np.nanmin(f0), np.nanmax(f0)
    f["f0_rentang"] = f["f0_maks"] - f["f0_min"]
    f["f0_lereng"] = np.polyfit(np.arange(len(f0)), f0, 1)[0] if len(f0) > 2 else 0.0
    f["porsi_bersuara"] = bersuara.mean()
    return f


def bingkai_mediapipe(y16):
    """Potong 0,975 detik tanpa tumpang tindih, bingkai terakhir diisi nol, seperti MediaPipe."""
    n = max(1, int(np.ceil(len(y16) / BINGKAI)))
    pad = np.zeros(n * BINGKAI, dtype=np.float32)
    pad[: len(y16)] = y16
    return pad.reshape(n, BINGKAI)


def main():
    d = pd.read_csv("data/daftar.csv")
    it = Interpreter(model_path=MODEL, experimental_preserve_all_tensors=True)
    it.allocate_tensors()
    masuk, keluar = it.get_input_details()[0]["index"], it.get_output_details()[0]["index"]
    i_embed = next(t["index"] for t in it.get_tensor_details() if t["name"] == TENSOR_EMBED)
    opsi = audio.AudioClassifierOptions(base_options=mp.BaseOptions(model_asset_path=MODEL), max_results=-1,
                                        running_mode=audio.RunningMode.AUDIO_CLIPS)
    baris_ak, baris_skor, baris_emb, selisih = [], [], [], []
    with audio.AudioClassifier.create_from_options(opsi) as clf:
        nama_kelas = None
        for _, r in d.iterrows():
            y, sr = sf.read(r["file"], dtype="float32")
            baris_ak.append({"file": r["file"], **akustik(y, sr)})

            # Resampling dilakukan sendiri (resample_poly, filternya tetap dan bisa disalin ke browser).
            # Kalau MediaPipe diberi audio 8 kHz, resampler internalnya membuat skor beda sampai 0,2.
            y16 = resample_poly(y, SR_YAMNET // sr, 1).astype(np.float32)
            hasil = clf.classify(ad.AudioData.create_from_array(y16, SR_YAMNET))
            if nama_kelas is None:
                nama_kelas = [c.category_name for c in sorted(hasil[0].classifications[0].categories, key=lambda c: c.index)]
            skor = np.array([[c.score for c in sorted(h.classifications[0].categories, key=lambda c: c.index)] for h in hasil])
            baris_skor.append(np.concatenate([skor.mean(0), skor.max(0)]))

            emb, skor_lite = [], []
            for b in bingkai_mediapipe(y16):
                it.set_tensor(masuk, b)
                it.invoke()
                emb.append(it.get_tensor(i_embed).reshape(-1).copy())
                skor_lite.append(it.get_tensor(keluar).reshape(-1).copy())
            emb = np.array(emb)
            baris_emb.append(np.concatenate([emb.mean(0), emb.max(0)]))
            if len(skor_lite) == len(skor):
                selisih.append(np.abs(np.array(skor_lite) - skor).max())

    pd.DataFrame(baris_ak).to_csv("data/fitur_akustik.csv", index=False)
    kol = [f"rata_{n}" for n in nama_kelas] + [f"maks_{n}" for n in nama_kelas]
    pd.concat([d[["file"]], pd.DataFrame(baris_skor, columns=kol)], axis=1).to_csv("data/fitur_skor.csv", index=False)
    kol = [f"rata_e{i}" for i in range(1024)] + [f"maks_e{i}" for i in range(1024)]
    pd.concat([d[["file"]], pd.DataFrame(baris_emb, columns=kol)], axis=1).to_csv("data/fitur_embed.csv", index=False)
    print(f"selesai: {len(d)} rekaman")
    if selisih:
        print(f"cek pembingkaian: skor LiteRT vs MediaPipe, selisih maksimum {max(selisih):.2e} pada {len(selisih)} rekaman yang jumlah bingkainya sama")


if __name__ == "__main__":
    main()
