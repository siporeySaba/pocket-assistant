# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = [
#   "faster-whisper==1.2.1",
#   "ctranslate2>=4.6.3,<5",
#   "numpy>=1.26",
# ]
# ///
"""Hebrew transcription of one audio/video file, printed as plain text (UTF-8).

    uv run transcribe.py <file>            # Telegram voice (.oga), mp3, m4a, wav, mp4...
    uv run transcribe.py --test            # just load the model (setup check)

Model: ivrit-ai/whisper-large-v3-turbo-ct2 – free, offline, the best Hebrew model we know.
First run downloads ~1.6 GB. Set HF_HUB_CACHE to reuse an existing download.
Needs ffmpeg on PATH (or FFMPEG=<path>).
"""
import os
import subprocess
import sys
import tempfile
import wave

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")
sys.stdout.reconfigure(encoding="utf-8", errors="replace")

REPO = "ivrit-ai/whisper-large-v3-turbo-ct2"
REVISION = "72ad623a37947395efcc3933132353790e5a12f5"


def load_model():
    from faster_whisper import WhisperModel
    try:
        import ctranslate2
        gpu = ctranslate2.get_cuda_device_count() > 0
    except Exception:
        gpu = False
    return WhisperModel(REPO, revision=REVISION,
                        device="cuda" if gpu else "cpu",
                        compute_type="float16" if gpu else "int8")


def to_wav(src: str, dst: str):
    ff = os.environ.get("FFMPEG", "ffmpeg")
    subprocess.run([ff, "-y", "-v", "error", "-i", src, "-vn", "-ac", "1", "-ar", "16000",
                    "-c:a", "pcm_s16le", dst], check=True)


def main():
    if len(sys.argv) < 2:
        print("usage: transcribe.py <file> | --test"); sys.exit(2)
    if sys.argv[1] == "--test":
        load_model(); print("ok"); return
    src = sys.argv[1]
    if not os.path.isfile(src):
        print(f"file not found: {src}"); sys.exit(1)
    import numpy as np
    with tempfile.TemporaryDirectory() as d:
        wav = os.path.join(d, "a.wav")
        to_wav(src, wav)
        with wave.open(wav) as f:
            audio = np.frombuffer(f.readframes(f.getnframes()), np.int16).astype(np.float32) / 32768.0
    model = load_model()
    segments, info = model.transcribe(audio, language="he", beam_size=5, vad_filter=True)
    lines = []
    for s in segments:
        m, sec = divmod(int(s.start), 60)
        lines.append(f"[{m:02d}:{sec:02d}] {s.text.strip()}")
    print("\n".join(lines) if lines else "(לא זוהה דיבור)")


if __name__ == "__main__":
    main()
