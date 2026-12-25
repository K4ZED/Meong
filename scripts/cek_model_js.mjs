// Cek peluang dari web/model.js sama dengan predict_proba scikit-learn pada 60 contoh uji.
// Pemakaian: node scripts/cek_model_js.mjs
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { siapkan, peluang } = require("../web/model.js");
const m = siapkan(JSON.parse(readFileSync("web/model.json", "utf8")));
const uji = JSON.parse(readFileSync("data/contoh_uji.json", "utf8"));

let selisihMaks = 0, samaTeratas = 0;
uji.fitur.forEach((f, i) => {
  const p = peluang(m, f);
  const ref = uji.peluang[i];
  p.forEach((v, k) => { selisihMaks = Math.max(selisihMaks, Math.abs(v - ref[k])); });
  const teratas = (a) => a.indexOf(Math.max(...a));
  if (teratas(p) === teratas(ref)) samaTeratas++;
});
console.log(`selisih peluang maksimum ${selisihMaks.toExponential(2)}, kelas teratas sama ${samaTeratas}/${uji.fitur.length}`);
process.exit(selisihMaks < 1e-4 ? 0 : 1);
