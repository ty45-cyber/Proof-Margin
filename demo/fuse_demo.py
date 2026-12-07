import json, os, subprocess, tempfile

VIDEO = r"C:\Users\Hp\Videos\Captures\PolicyProof — TapeOut Execution Inspector (X Layer) - Google Chrome 2026-12-08 00-27-24.mp4"
AUDIO_DIR = r"C:\Users\Hp\Desktop\OKX Hackathon\demo\audio"
AUDIOS = [os.path.join(AUDIO_DIR, f"s{i}.mp3") for i in range(1, 7)]
BASE, EXT = os.path.splitext(VIDEO)
OUT = f"{BASE}.final{EXT}"

def probe_duration(path):
    out = subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "json", path], text=True)
    return float(json.loads(out)["format"]["duration"])

for p in [VIDEO, *AUDIOS]:
    if not os.path.isfile(p): raise FileNotFoundError(f"Missing file: {p}")

with tempfile.NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as f:
    list_path = f.name
    for a in AUDIOS: f.write(f"file '{a.replace(chr(92), '/').replace(chr(39), '')}'\n")

try:
    v_dur, a_dur = probe_duration(VIDEO), sum(probe_duration(a) for a in AUDIOS)
    vf = ["-vf", f"tpad=stop_mode=clone:stop_duration={max(0.0, a_dur - v_dur):.3f}"] if v_dur < a_dur else []
    cmd = ["ffmpeg", "-y", "-i", VIDEO, "-f", "concat", "-safe", "0", "-i", list_path, *vf, "-t", f"{a_dur:.3f}", "-map", "0:v:0", "-map", "1:a:0", "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", OUT]
    subprocess.run(cmd, check=True)
    print(f"Saved {OUT} ({a_dur:.2f}s)")
finally:
    if os.path.exists(list_path): os.remove(list_path)