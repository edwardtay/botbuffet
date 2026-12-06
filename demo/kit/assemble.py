# Cuts each scene out of the recording, lays its voiceover under it, and joins them.
# Usage: python3 assemble.py <outdir> <final.mp4>
import json, subprocess, sys, pathlib
OUT = pathlib.Path(sys.argv[1]).resolve(); FINAL = sys.argv[2]
ROOT = pathlib.Path(__file__).resolve().parent.parent
m = json.loads((OUT / "marks.json").read_text())
# Find the true scene starts in the video: each scene opens with a magenta square in the corner.
raw = subprocess.check_output(["ffmpeg", "-v", "error", "-i", m["video"], "-vf", "fps=50,crop=4:4:1:1,scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"])
on = [raw[i] > 180 and raw[i + 1] < 90 and raw[i + 2] > 180 for i in range(0, len(raw) - 2, 3)]
starts = [k / 50 for k in range(len(on)) if on[k] and (k == 0 or not on[k - 1])]
print("sync starts", [round(x, 2) for x in starts], "marks", [round(x["start"], 2) for x in m["marks"]])
assert len(starts) == len(m["marks"]), "sync marker count mismatch"
for s, v in zip(m["marks"], starts):
    s["end"] = v + (s["end"] - s["start"]); s["start"] = v
parts = []
for i, s in enumerate(m["marks"]):
    seg = OUT / f"seg{i:02}.mp4"; L = s["end"] - s["start"]
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{s['start']:.3f}", "-t", f"{L:.3f}", "-i", m["video"],
        "-i", str(ROOT / (sys.argv[3] if len(sys.argv) > 3 else "vo") / f"{s['id']}.mp3"),
        "-filter_complex", f"[0:v]fps=30,scale=1920:1080,setsar=1[v];[1:a]aresample=48000,apad,atrim=0:{L:.3f}[a]",
        "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-ac", "2", str(seg)], check=True)
    parts.append(seg)
lst = OUT / "list.txt"; lst.write_text("".join(f"file '{p}'\n" for p in parts))
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", str(lst), "-c", "copy", "-movflags", "+faststart", FINAL], check=True)
print(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration:stream=codec_name,width,height", "-of", "compact", FINAL]).decode())
