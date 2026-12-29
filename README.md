# Ciao Giulia

Un lettore di audiolibri per iPad: scegli un PDF e la pagina lo legge ad alta voce, saltando numeri di pagina, note e intestazioni.

Tutto avviene nel browser. I PDF non vengono caricati da nessuna parte.

Per leggere i PDF usa [PDF.js](https://mozilla.github.io/pdf.js/) di Mozilla (licenza Apache 2.0, in `pdfjs/LICENSE.txt`).

## Voci naturali

Le voci Giada, Sofia, Chiara, Elena e Bianca vengono da [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) di Supertone
(licenza OpenRAIL-M, con [limiti d'uso](https://huggingface.co/Supertone/supertonic-3/blob/main/LICENSE)), nella
[versione compatta](https://huggingface.co/csukuangfj2/sherpa-onnx-supertonic-3-tts-int8-2026-05-11) preparata per sherpa-onnx.
Il browser le scarica da Hugging Face la prima volta, poi l'audio si calcola sul dispositivo con
[ONNX Runtime Web](https://onnxruntime.ai/) (licenza MIT, in `ort/LICENSE.txt`). Il testo dei libri non viene inviato.
