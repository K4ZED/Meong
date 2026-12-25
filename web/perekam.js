// AudioWorklet: kirim potongan suara mentah dari mikrofon ke halaman, tanpa kompresi.
class Perekam extends AudioWorkletProcessor {
  process(masuk) {
    const kanal = masuk[0] && masuk[0][0];
    if (kanal) this.port.postMessage(kanal.slice(0));
    return true;
  }
}
registerProcessor("perekam", Perekam);
