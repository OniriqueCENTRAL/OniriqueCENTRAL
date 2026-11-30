# Écoute un extrait de film (appelé par server/src/repliques.js) : python ecoute.py <modèle> <son.wav 16 kHz mono>
# Rend sur la sortie { "language", "segments": [{ "start", "end", "logprob", "words": [[début, fin, texte, confiance]] }] }.
import json, sys, wave
import numpy as np
from faster_whisper import WhisperModel

with wave.open(sys.argv[2]) as w:
    audio = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
model = WhisperModel(sys.argv[1], device="cpu", compute_type="int8", cpu_threads=3, local_files_only=True)
segments, info = model.transcribe(audio, beam_size=1, word_timestamps=True, vad_filter=True, condition_on_previous_text=False)
print(json.dumps({"language": info.language, "segments": [
    {"start": s.start, "end": s.end, "logprob": s.avg_logprob, "words": [[w.start, w.end, w.word, w.probability] for w in s.words or []]} for s in segments]}))
