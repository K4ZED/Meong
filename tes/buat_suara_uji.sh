#!/usr/bin/env bash
# Buat file suara untuk uji_lengkap.js: mikrofon palsu, OGG, dua meong, dan empat file yang harus ditolak.
# Pemakaian: TES_KERJA=/folder/kerja ./buat_suara_uji.sh   (bawaan: folder scratchpad sesi)
set -euo pipefail
U="${TES_KERJA:-/tmp/claude-1000/s/936737919055/scratchpad/meong_uji}"
W="$(cd "$(dirname "$0")/../web/contoh" && pwd)"
D="$(cd "$(dirname "$0")/../data/raw/dataset/dataset" && pwd)"
mkdir -p "$U" && cd "$U"
f() { ffmpeg -v error -y "$@"; }
# mikrofon palsu: 0,6 detik hening, meong menunggu makan (48 kHz), 3 detik hening; Chrome memutarnya berulang
f -f lavfi -i anullsrc=r=48000:cl=mono -t 0.6 s1.wav
f -i "$W/menunggu_makan.wav" -ar 48000 -ac 1 m48.wav
f -f lavfi -i anullsrc=r=48000:cl=mono -t 3 s2.wav
f -i s1.wav -i m48.wav -i s2.wav -filter_complex "[0][1][2]concat=n=3:v=0:a=1" -c:a pcm_s16le mik.wav
f -i "$D/B_ANI01_MC_FN_SIM01_102.wav" -ar 48000 -c:a libopus meong.ogg
# dua suara: meong sendirian dipelankan 0,3x, jeda 1,5 detik, meong disikat utuh
f -i "$W/sendirian.wav" -af volume=0.3 pelan.wav
f -f lavfi -i anullsrc=r=8000:cl=mono -t 1.5 -c:a pcm_s16le jeda.wav
f -i pelan.wav -i jeda.wav -i "$W/disikat.wav" -filter_complex "[0][1][2]concat=n=3:v=0:a=1" -c:a pcm_s16le -ar 8000 dua.wav
# harus ditolak
f -f lavfi -i anullsrc=r=44100:cl=mono -t 3 -c:a pcm_s16le hening.wav
f -f lavfi -i "anoisesrc=r=8000:a=0.01" -t 70 -c:a pcm_s16le panjang.wav
f -f lavfi -i "sine=f=600:r=8000" -t 10 -c:a pcm_s16le nada10.wav
echo "ini bukan suara" > bukan.wav
rm -f s1.wav s2.wav m48.wav pelan.wav jeda.wav
echo "file uji dibuat di $U"
