# Cat Meow Translator

A web demo that listens to one meow and shows its guess among three situations (asking for food, being brushed, alone in an unfamiliar place), with a probability for each. You can record with the microphone, upload a sound file or try three sample meows. Everything runs in the browser and no audio is uploaded. The microphone only turns on when you press the button. The demo page is in Indonesian.

The more useful result is how far the guess can be trusted, so I measured it on cats the model had never heard.

## How it works

From each meow it measures length, pitch, loudness and tone color (MFCC), about 100 numbers in all. A support vector machine turns them into a probability for each situation. The measuring code is written once in JavaScript (`web/fitur.js`) and also used to prepare the training data, so the browser computes exactly what the model learned from.

## Results

Trained on 440 meows from 21 cats. On a random split it scores about 70%. On cats it has never heard it scores 48% (51% for the best offline model), where guessing gives 33%. These are balanced accuracy, so each situation counts equally.

The gap is the finding: the same measurements can name which of the 21 cats is meowing 75% of the time, so a random split rewards recognizing the cat, not the meaning. A large pretrained audio model (YAMNet) did worse than simple sound measurements, 45.5% against 51.1%.

Limits: three situations, 21 cats of two breeds recorded in Italy. It is not a tool for cat health or behavior.

## Run the demo

```bash
python3 -m http.server 8000 --directory web
# open http://localhost:8000 (the microphone works on localhost and on https)
```

## Deploy on Vercel

Import the repository as a static site. `vercel.json` sets no build command and `web` as the output directory. If the page comes up as a 404, set Root Directory to `web` in the project settings instead.

## Retrain

`scripts/` holds the experiments, in Python 3.12 with `requirements.txt`:

| Script | Does |
|---|---|
| `ekstrak.py` | features from the 440 CatMeows recordings |
| `evaluasi.py` | compares feature groups and models under three ways of splitting the data |
| `evaluasi_peluang.py` | accuracy when the guess is the situation with the highest probability, as on the page |
| `kenali_kucing.py` | checks whether the features recognize the cat better than the meaning |
| `ekspor_web.py` | trains the demo model on all 440 meows and writes `web/model.json` |
| `fitur_web.mjs`, `cek_model_js.mjs`, `cek_nada.py` | check that the JavaScript features and SVM match scikit-learn and librosa |

`hasil/` has the per-experiment results as CSV.

## Data and credits

CatMeows by Ludovico, Presti, Cannas, Battini and Mattiello (University of Milan), CC BY-NC 4.0, so this project is for non-commercial use. The recordings are not included here except the three sample meows in `web/contoh/`; download the rest from the source and put them in `data/`.

The experiment with a pretrained model uses YAMNet through MediaPipe (`models/yamnet.tflite`).
