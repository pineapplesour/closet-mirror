"""Re-mux a recording from OUT/timing.json, cutting one waiting stretch (labelled on screen).
usage: python3 remux.py OUT CUT_FROM CUT_TO   (seconds on the recording timeline)"""
import json, os, subprocess, sys
OUT = sys.argv[1]
A, B = (float(sys.argv[2]), float(sys.argv[3])) if len(sys.argv) > 3 else (1e9, 1e9 + 1)
d = json.load(open(os.path.join(OUT, "timing.json"))); t0, T = d["t0"], d["T"]
cut = B - A if A < 1e8 else 0.0
def shift(x): return x if x <= A else (A if x < B else x - cut)
fr = [(ts - t0, fn) for ts, fn in d["frames"]]
keep = [(shift(t), fn) for t, fn in fr if not (A < t < B)]
# the frame on screen at B (last one before it) continues after the cut
before_b = [f for t, f in fr if t <= B]
if before_b and A < 1e8: keep.append((A + 0.0001, before_b[-1])); keep.sort()
end = T - cut
lst = os.path.join(OUT, "frames_cut.txt")
with open(lst, "w") as f:
    for k, (t, fn) in enumerate(keep):
        nxt = keep[k + 1][0] if k + 1 < len(keep) else end
        f.write(f"file '{fn}'\nduration {max(0.001, nxt - t):.4f}\n")
    f.write(f"file '{keep[-1][1]}'\n")
audio_in, filt = [], []
FIX = json.load(open(os.path.join(OUT, "fix.json"))) if os.path.exists(os.path.join(OUT, "fix.json")) else {}
for k, s in enumerate(d["scenes"]):
    mp3 = os.path.join(OUT, f"tts_{s['id']}_new.mp3") if s["id"] in FIX and not s["id"].startswith("_") else os.path.join(OUT, f"tts_{s['id']}.mp3")
    audio_in += ["-i", mp3]
    filt.append(f"[{k+1}:a]adelay={int(shift(s['start']) * 1000)}:all=1[a{k}]")
filt.append("".join(f"[a{k}]" for k in range(len(d["scenes"]))) + f"amix=inputs={len(d['scenes'])}:normalize=0[aout]")
label = f"Waiting cut - {cut:.0f} s. Real time per layer is shown on the step."
font = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
vf = (f"fps=30,scale=1920:1080:flags=lanczos,drawtext=fontfile={font}:text='{label}':x=(w-tw)/2:y=h-90:fontsize=34:fontcolor=white:"
      f"box=1:boxcolor=0x191f28@0.88:boxborderw=18:enable='between(t,{A:.2f},{A+3.5:.2f})'")
if A > 1e8: vf = "fps=30,scale=1920:1080:flags=lanczos"
for sid, fx in FIX.items():
    if sid.startswith("_"): continue
    sc = next(x for x in d["scenes"] if x["id"] == sid); a, b = shift(sc["start"]), shift(sc["end"])
    en = f"enable='between(t,{a:.2f},{b:.2f})'"
    vf += f",drawbox=x=860:y=105:w=1000:h=260:color=0xf2f4f6:t=fill:{en}"
    for i, line in enumerate(fx["lines"]):
        tf = os.path.join(OUT, f"fixline_{sid}_{i}.txt"); open(tf, "w").write(line)
        vf += f",drawtext=fontfile={font}:textfile={tf}:x=870:y={122 + i * 57}:fontsize=39:fontcolor=0x191f28:{en}"
for i_ov, ov in enumerate(FIX.get("_overlays", [])):  # captions the recorder failed to update, placed at their srt times
    a, b = next((x[0], x[1]) for x in d["srt"] if x[2].startswith(ov["srt_starts"]))
    if "until_scene" in ov: b = next(x["start"] for x in d["scenes"] if x["id"] == ov["until_scene"])
    a, b = shift(a - (d["frames"][0][0] - t0)), shift(b - (d["frames"][0][0] - t0))
    en = f"enable='between(t,{a:.2f},{b:.2f})'"
    vf += f",drawbox=x=860:y=105:w=1000:h=260:color=0xf2f4f6:t=fill:{en}"
    for i, line in enumerate(ov["lines"]):
        tf = os.path.join(OUT, f"ovline_{i_ov}_{i}.txt"); open(tf, "w").write(line)
        vf += f",drawtext=fontfile={font}:textfile={tf}:x=870:y={122 + i * 57}:fontsize=39:fontcolor=0x191f28:{en}"
vf += ",format=yuv420p"
subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", lst, *audio_in, "-filter_complex", ";".join(filt),
                "-map", "0:v", "-map", "[aout]", "-vf", vf, "-c:v", "libx264", "-crf", "20", "-preset", "medium", "-c:a", "aac", "-b:a", "160k",
                "-shortest", os.path.join(OUT, "demo_cut.mp4")], check=True)
def ts(x):
    x = max(0.0, x); h, m = int(x // 3600), int(x % 3600 // 60); return f"{h:02d}:{m:02d}:{x % 60:06.3f}".replace(".", ",")
with open(os.path.join(OUT, "demo_cut.srt"), "w") as f:
    for k, (a, b, text) in enumerate(d["srt"]):
        for sid, fx in FIX.items():
            if not sid.startswith("_") and text in fx.get("old", ""): text = fx["say"]
        a = a - (d["frames"][0][0] - t0); b = b - (d["frames"][0][0] - t0)
        f.write(f"{k+1}\n{ts(shift(a))} --> {ts(shift(b))}\n{text}\n\n")
print("cut", round(cut, 1), "s; length", round(end, 1))
