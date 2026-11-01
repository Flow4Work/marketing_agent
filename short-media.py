"""Extract local speech or on-screen copy from short public videos only."""
import json
import os
import re
import shutil
import subprocess
import sys
sys.stdout.reconfigure(encoding='utf-8')
import tempfile
import wave
from pathlib import Path
from yt_dlp import YoutubeDL

ROOT = Path(__file__).resolve().parent
CACHE = ROOT / "data" / "short-insights"
CACHE.mkdir(parents=True, exist_ok=True)
VIDEO_ID = sys.argv[1] if len(sys.argv) > 1 else ""
if not re.fullmatch(r"[A-Za-z0-9_-]{11}", VIDEO_ID):
    sys.exit(2)
TARGET = CACHE / (VIDEO_ID + ".json")

if TARGET.exists():
    try:
        print(TARGET.read_text(encoding="utf-8"))
        sys.exit(0)
    except Exception:
        pass

result = {"screenText": "", "speechText": "", "method": "unavailable", "duration": 0}
try:
    with tempfile.TemporaryDirectory(prefix="video-", dir=CACHE) as name:
        folder = Path(name)
        options = {
            "quiet": True, "noprogress": True, "no_warnings": True, "noplaylist": True,
            "format": "bv[height<=720][vcodec^=avc1]+ba/bv[height<=720]+ba/bv[height<=720]",
            "merge_output_format": "mkv",
            "outtmpl": str(folder / "source.%(ext)s"),
            "socket_timeout": 10, "retries": 1, "fragment_retries": 1,
            "match_filter": lambda info, incomplete: (
                "Duration exceeds Shorts maximum" if info.get("duration") and info["duration"] > 180
                else None
            ),
        }
        with YoutubeDL(options) as client:
            metadata = client.extract_info("https://www.youtube.com/watch?v=" + VIDEO_ID, download=True)
        duration = float(metadata.get("duration") or 0)
        if duration <= 0 or duration > 180:
            raise ValueError("Not an eligible short video")
        result["duration"] = round(duration, 1)
        files = [f for f in folder.iterdir() if f.suffix.lower() in (".mp4", ".mkv", ".webm")]
        if not files:
            raise FileNotFoundError("Media was unavailable")
        media = max(files, key=lambda f: f.stat().st_size)

        # 12 evenly sampled scenes, including silent clips with embedded text.
        image = folder / "contact.png"
        framerate = max(12.0 / duration, 0.15)
        subprocess.run(
            ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(media),
             "-vf", f"fps={framerate:.5f},scale=320:-1,tile=4x3",
             "-frames:v", "1", str(image)], timeout=15, check=True,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
        )
        if image.exists():
            try:
                ocr = subprocess.run(
                    ["powershell.exe", "-NoProfile", "-ExecutionPolicy", "Bypass",
                     "-File", str(ROOT / "short-ocr.ps1"), "-ImagePath", str(image)],
                    timeout=15, check=True, capture_output=True
                )
                result["screenText"] = " ".join(
                    ocr.stdout.decode("utf-8", "replace").split()
                )[:2600]
            except Exception:
                pass

        # Local CPU speech recognition. VAD ignores music-only Shorts.
        try:
            audiofile = folder / "audio.wav"
            subprocess.run(
                ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-i", str(media),
                 "-vn", "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", str(audiofile)],
                timeout=15, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL
            )
            import numpy as np
            from faster_whisper import WhisperModel
            with wave.open(str(audiofile), "rb") as wav:
                audio = np.frombuffer(
                    wav.readframes(wav.getnframes()), dtype=np.int16
                ).astype(np.float32) / 32768
            model = WhisperModel(
                "base", device="cpu", compute_type="int8",
                download_root=str(ROOT / "data" / "asr-model")
            )
            segments, _ = model.transcribe(
                audio, language="ko", beam_size=2,
                condition_on_previous_text=False, vad_filter=True
            )
            words = [
                seg.text.strip() for seg in segments
                if seg.avg_logprob > -1.15 and seg.no_speech_prob < .65
            ]
            speech = " ".join(words).strip()
            if len(speech) >= 15:
                result["speechText"] = speech[:10000]
        except Exception:
            pass
        result["method"] = ("speech+screen" if result["speechText"] and result["screenText"]
                            else "speech" if result["speechText"]
                            else "screen" if result["screenText"]
                            else "unavailable")
    if result["method"] != "unavailable":
        TARGET.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")
except Exception as e:
    result["errorType"] = type(e).__name__
print(json.dumps(result, ensure_ascii=False))
