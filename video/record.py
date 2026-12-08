"""Record the Closet Mirror demo video by driving the real deployed app, narration timed to each scene.

usage: python3 record.py BASE_URL OUT_DIR
  1. edge-tts narrates each scene of scenes.json
  2. Playwright opens a wrapper page on the app's own origin: the app runs unchanged in a phone-sized iframe
     on the left; the right side shows the caption and every /api call the app makes (method, path, status).
  3. CDP screencast frames with timestamps -> constant 30 fps video + narration -> OUT_DIR/demo.mp4 (+ demo.srt)
"""
import sys, os, json, time, subprocess, re, base64
from playwright.sync_api import sync_playwright

BASE, OUT = sys.argv[1].rstrip("/"), os.path.abspath(sys.argv[2])
HERE = os.path.dirname(os.path.abspath(__file__))
os.makedirs(OUT, exist_ok=True)
W, H, DPR = 1280, 720, 1.5
EDGE = os.path.expanduser("~/miniconda3/bin/edge-tts")
VOICE = "en-US-AvaNeural"
CHROME = os.path.expanduser("~/.cache/ms-playwright/chromium-1200/chrome-linux64/chrome")
scenes = json.load(open(os.path.join(HERE, "scenes.json")))
for s in scenes:
    mp3 = os.path.join(OUT, f"tts_{s['id']}.mp3")
    if not os.path.exists(mp3):
        subprocess.run([EDGE, "--voice", VOICE, "--rate=+4%", "--text", s["say"], "--write-media", mp3], check=True, capture_output=True)
    s["dur"] = float(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3], capture_output=True, text=True).stdout.strip())
    print(s["id"], round(s["dur"], 1), flush=True)
print("narration total", round(sum(s["dur"] for s in scenes), 1), flush=True)

WRAP = """<!doctype html><html><head><meta charset="utf-8"><style>
*{box-sizing:border-box} body{margin:0;width:1280px;height:720px;overflow:hidden;background:#f2f4f6;font-family:-apple-system,"Segoe UI",Inter,sans-serif;color:#191f28}
#phone{position:absolute;left:96px;top:14px;width:414px;height:692px;border-radius:44px;background:#191f28;padding:12px;box-shadow:0 20px 60px rgba(0,0,0,.18)}
#app{width:390px;height:668px;border:0;border-radius:32px;background:#fff;display:block}
#side{position:absolute;left:580px;top:40px;width:640px;height:640px;display:flex;flex-direction:column;gap:18px}
#brand{font-size:18px;font-weight:700;color:#3182f6}
#cap{font-size:27px;line-height:1.38;font-weight:650;letter-spacing:-.01em;min-height:190px}
#apihead{font-size:14px;font-weight:700;color:#6b7684;text-transform:uppercase;letter-spacing:.06em}
#api{background:#191f28;color:#e5e8eb;border-radius:18px;padding:14px 18px;font:15px/1.65 ui-monospace,Menlo,Consolas,monospace;flex:1;overflow:hidden}
#api .r{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#api .m{color:#64a8ff;font-weight:700} #api .ok{color:#3fd28b} #api .wait{color:#ffc342} #api .bad{color:#ff6b6b} #api .t{color:#8b95a1}
#api .empty{color:#8b95a1}
#card{position:absolute;inset:0;background:#fff;display:none;align-items:center;justify-content:center;z-index:5}
#card .in{max-width:1040px;padding:40px}
#cur{position:absolute;left:300px;top:360px;width:24px;height:24px;margin:-12px 0 0 -12px;border-radius:50%;background:rgba(49,130,246,.3);border:2px solid #3182f6;z-index:9;pointer-events:none;transition:left .55s ease,top .55s ease}
</style></head><body>
<div id="phone"><iframe id="app" src="APPURL"></iframe></div>
<div id="side"><div id="brand">Closet Mirror · on the Clothsy AI try-on API</div><div id="cap"></div>
<div id="apihead">What the app is calling right now</div><div id="api"><div class="empty">No API calls yet - sample looks are served from the site.</div></div></div>
<div id="card"><div class="in" id="cardin"></div></div><div id="cur"></div>
<script>
const rows = [];
function log(html){ const api=document.getElementById('api'); if(api.querySelector('.empty')) api.innerHTML=''; rows.push(html); if(rows.length>14) rows.shift(); api.innerHTML = rows.map(r=>'<div class="r">'+r+'</div>').join(''); }
let polls = null;
function hook(){
  const w = document.getElementById('app').contentWindow;
  if (!w || w.__hooked) return; w.__hooked = true;
  const orig = w.fetch.bind(w);
  w.fetch = async (input, init = {}) => {
    const url = String(input && input.url || input); const method = (init.method || 'GET').toUpperCase();
    if (!url.includes('/api/')) return orig(input, init);
    const path = url.replace(/^https?:\\/\\/[^/]+/, '').replace(/(img|tryon)[_-][A-Za-z0-9_-]{6,}/g, m => m.slice(0, 10) + '…');
    const t0 = performance.now();
    let extra = '';
    try { if (method === 'POST' && path.startsWith('/api/tryons')) { const b = JSON.parse(init.body); extra = ' <span class="t">idem ' + String(b.idempotencyKey).slice(0, 14) + '… consent ' + b.consent + '</span>'; } } catch {}
    const res = await orig(input, init);
    const ms = Math.round(performance.now() - t0);
    const cls = res.status < 300 ? 'ok' : res.status === 429 || res.status === 503 ? 'wait' : 'bad';
    if (method === 'GET' && /\\/api\\/tryons\\//.test(path)) {
      let st = ''; try { st = (await res.clone().json()).status } catch {}
      if (polls && polls.path === path && st !== 'success' && st !== 'failed') { polls.n++; rows[rows.length-1] = '<span class="m">GET</span> ' + path + ' <span class="'+cls+'">' + res.status + ' ' + st + '</span> <span class="t">poll ×' + polls.n + '</span>'; log(rows.pop()); return res; }
      polls = { path, n: 1 };
      log('<span class="m">GET</span> ' + path + ' <span class="'+cls+'">' + res.status + ' ' + st + '</span>');
      return res;
    }
    polls = null;
    log('<span class="m">' + method + '</span> ' + path + ' <span class="'+cls+'">' + res.status + '</span> <span class="t">' + ms + ' ms</span>' + extra);
    return res;
  };
}
document.getElementById('app').addEventListener('load', hook);
setInterval(hook, 300);
</script></body></html>"""

srt, t0 = [], None
PG = [None]
def now(): return time.monotonic() - t0
def nap(sec=0.05): PG[0].wait_for_timeout(int(sec * 1000))

def cap(text): PG[0].evaluate("t => { document.getElementById('cap').textContent = t }", text)

def chunks(text):
    parts = re.split(r"(?<=[.!?:])\s+", text); out, cur = [], ""
    for p in parts:
        if len(cur) + len(p) > 150 and cur: out.append(cur); cur = p
        else: cur = (cur + " " + p).strip()
    return out + ([cur] if cur else [])

def scene(sid, actions, min_extra=0.6, pre=None):
    if pre: pre(lambda: None)  # silent set-up, so the narration starts on the right screen
    s = next(x for x in scenes if x["id"] == sid); start = now(); s["start"] = start
    parts = chunks(s["say"]); total = sum(len(p) for p in parts); marks, acc = [], 0
    for p in parts: marks.append((start + s["dur"] * acc / total, p)); acc += len(p)
    st = {"i": 0}
    def tick():
        while st["i"] < len(marks) and now() >= marks[st["i"]][0]:
            cap(marks[st["i"]][1]); st["i"] += 1
    tick(); actions(tick)
    while now() < start + s["dur"] + min_extra: tick(); nap()
    s["end"] = now(); print(f"scene {sid} {s['start']:.1f}-{s['end']:.1f} (narration {s['dur']:.1f})", flush=True)
    for k, (t, p) in enumerate(marks):
        srt.append((t, marks[k + 1][0] if k + 1 < len(marks) else start + s["dur"] + 0.3, p))

def wait(sec, tick):
    t = time.monotonic(); n = 0; worst = 0
    while time.monotonic() - t < sec:
        a = time.monotonic(); tick(); nap(0.05); n += 1; worst = max(worst, time.monotonic() - a)
    if time.monotonic() - t > sec + 1: print(f"  slow wait {sec}s took {time.monotonic()-t:.1f}s, {n} loops, worst {worst:.1f}s", flush=True)

def F(): return PG[0].frame_locator("#app")

def move(sel, tick, nth=0):
    a = time.monotonic()
    loc = F().locator(sel).nth(nth); loc.scroll_into_view_if_needed(); box = loc.bounding_box()
    if time.monotonic() - a > 2: print(f"  slow move {sel} {time.monotonic()-a:.1f}s", flush=True)
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    PG[0].evaluate("([x,y]) => { const c = document.getElementById('cur'); c.style.left = x + 'px'; c.style.top = y + 'px'; }", [x, y])
    wait(0.65, tick)

def click(sel, tick, pause=0.6, nth=0):
    move(sel, tick, nth); a = time.monotonic(); F().locator(sel).nth(nth).click()
    if time.monotonic() - a > 2: print(f"  slow click {sel} {time.monotonic()-a:.1f}s", flush=True)
    a = time.monotonic(); wait(pause, tick)
    if time.monotonic() - a > pause + 2: print(f"  slow wait {sel} {time.monotonic()-a:.1f}s", flush=True)

def go(hashpart, tick, pause=0.8):
    PG[0].evaluate("h => { document.getElementById('app').contentWindow.location.hash = h }", hashpart); wait(pause, tick)

def card(html):
    PG[0].evaluate("h => { const c = document.getElementById('card'); document.getElementById('cardin').innerHTML = h; c.style.display = h ? 'flex' : 'none'; }", html)

def slide(sel, val, tick, steps=14):
    loc = F().locator(sel).first; cur = float(loc.evaluate("e => e.value")); move(sel, tick)
    for k in range(1, steps + 1):
        v = round(cur + (val - cur) * k / steps)
        loc.evaluate("(e, v) => { e.value = v; e.dispatchEvent(new Event('input', {bubbles: true})); e.dispatchEvent(new Event('change', {bubbles: true})); }", v); wait(0.07, tick)

TITLE = """<div style="font-size:24px;font-weight:700;color:#3182f6;margin-bottom:22px">HackTheFashion Global'26 · Styling &amp; Wardrobe</div>
<div style="font-size:64px;font-weight:800;line-height:1.12;letter-spacing:-.03em">Closet Mirror</div>
<div style="font-size:40px;font-weight:700;line-height:1.25;letter-spacing:-.02em;margin-top:12px;color:#333d4b">Wear what you own.<br><span style="color:#3182f6">Try on only what you're missing.</span></div>
<div style="font-size:21px;color:#6b7684;margin-top:28px">A mobile web app on the Clothsy AI virtual try-on API</div>"""
API = """<div style="font-size:38px;font-weight:800;letter-spacing:-.02em;margin-bottom:22px">How it uses the Clothsy AI API</div>
<table style="font-size:21px;line-height:1.5;border-collapse:collapse;width:100%">
<tr><td style="padding:8px 18px 8px 0;font-family:ui-monospace,monospace;color:#3182f6;white-space:nowrap">POST /images</td><td>photo uploaded once, id reused for 24 h; GPS/EXIF stripped in the browser</td></tr>
<tr><td style="padding:8px 18px 8px 0;font-family:ui-monospace,monospace;color:#3182f6">POST /tryons</td><td>one garment per call; each <b>resultUrl</b> becomes the next <b>personImageUrl</b> (layers)</td></tr>
<tr><td style="padding:8px 18px 8px 0;font-family:ui-monospace,monospace;color:#3182f6">GET /tryons/{id}</td><td>polled every 2.5 s; progress and time per layer on screen</td></tr>
<tr><td style="padding:8px 18px 8px 0;color:#6b7684">Never pay twice</td><td>every layer cached by (person, garments so far); deterministic Idempotency-Key; retries honour Retry-After</td></tr>
<tr><td style="padding:8px 18px 8px 0;color:#6b7684">Key on the server</td><td>Cloudflare Pages Function; public and judge credit pools</td></tr>
<tr><td style="padding:8px 18px 8px 0;color:#6b7684">Checks, measured</td><td>tuned on 38 real results; then on 15 later ones placement 14/15 right, colour 6/6. Retrying a misplaced photo: 0 of 9 fixed</td></tr></table>
<div style="font-size:18px;color:#6b7684;margin-top:24px">Narration is synthetic (edge-tts). Sample models are AI-generated, not real people. Garment photos: Wikimedia Commons, credited in the repo.</div>"""
CLOSE = """<div style="font-size:64px;font-weight:800;line-height:1.12;letter-spacing:-.03em">Closet Mirror</div>
<div style="font-size:38px;font-weight:700;line-height:1.25;margin-top:12px;color:#333d4b">Wear what you own.<br><span style="color:#3182f6">Try on only what you're missing.</span></div>
<div style="font-size:23px;color:#6b7684;margin-top:30px;line-height:1.6">closet-mirror.pages.dev · github.com/pineapplesour/closet-mirror<br>Built by a student at Yonsei University</div>"""

with sync_playwright() as p:
    b = p.chromium.launch(executable_path=CHROME)
    ctx = b.new_context(viewport={"width": W, "height": H}, device_scale_factor=DPR)
    pg = ctx.new_page(); PG[0] = pg
    pg.route(BASE + "/__demo", lambda r: r.fulfill(status=200, content_type="text/html", body=WRAP.replace("APPURL", BASE + "/#today")))
    pg.goto(BASE + "/__demo"); pg.wait_for_timeout(2500)
    fdir = os.path.join(OUT, "frames"); os.makedirs(fdir, exist_ok=True)
    for f in os.listdir(fdir): os.remove(os.path.join(fdir, f))
    frames = []; cdp = ctx.new_cdp_session(pg)
    def on_frame(ev):
        fn = os.path.join(fdir, f"{len(frames):05d}.jpg")
        open(fn, "wb").write(base64.b64decode(ev["data"])); frames.append((time.monotonic(), fn))  # arrival time: the wall clock jumps on this machine
        try: cdp.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]})
        except Exception: pass
    cdp.on("Page.screencastFrame", on_frame)
    card(TITLE)
    cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 90, "maxWidth": int(W * DPR), "maxHeight": int(H * DPR), "everyNthFrame": 1})
    t0 = time.monotonic()
    scene("title", lambda tick: None)

    def today(tick):
        card(""); wait(0.6, tick); click("[data-act=sample-closet]", tick, pause=5.0)
        move(".outfit .score", tick); wait(1.5, tick); move(".outfit .reasons", tick); wait(1.2, tick); move(".outfit .factors", tick)
    scene("today", today)

    def layer(tick):
        click("[data-try]", tick, pause=1.0)
        wait(4.0, tick); move("#steps li", tick, nth=0); wait(1.2, tick); move("#steps li", tick, nth=1); wait(1.2, tick); move("#steps li", tick, nth=2)
    scene("layer", layer)

    def checks(tick):
        move("#steps .cc", tick, nth=2); wait(1.5, tick)
        move("#mr input[type=range]", tick); F().locator("#mr input[type=range]").evaluate("e => { let v=0; const t=setInterval(()=>{ v+=4; e.value=v; e.dispatchEvent(new Event('input',{bubbles:true})); if(v>=70) clearInterval(t); }, 60); }")
        wait(2.5, tick)
    scene("checks", checks)

    def live(tick):
        click("[data-close]", tick, pause=0.8)
        click("[data-occ=work]", tick, pause=1.0)
        sel = "[data-try='s-bottom-cobalt-skirt,s-top-black-tshirt,s-outer-brown-corduroy-blazer']"
        F().locator(sel).scroll_into_view_if_needed(); wait(0.8, tick)
        click(sel, tick, pause=1.5)
        click("[data-run]", tick, pause=1.0)
        end = time.monotonic() + 150  # poll instead of a blocking wait, so captions keep updating
        while time.monotonic() < end and not F().locator("[data-wore-now], .err").count(): wait(0.3, tick)
    scene("live", live, min_extra=0.3)

    def livedone(tick):
        move("#steps li", tick, nth=1); wait(1.5, tick)
        move("#mr input[type=range]", tick); F().locator("#mr input[type=range]").evaluate("e => { let v=0; const t=setInterval(()=>{ v+=3; e.value=v; e.dispatchEvent(new Event('input',{bubbles:true})); if(v>=80) clearInterval(t); }, 50); }")
        wait(2.0, tick)
    scene("livedone", livedone)

    def shop_pick(title, tick):
        go("buy", tick, 1.0)
        if F().locator("[data-act=clear-cand]").count(): click("[data-act=clear-cand]", tick, pause=0.8)
        titles = F().locator("[data-shop]").all_inner_texts(); i = next(k for k, t in enumerate(titles) if title in t)
        F().locator("[data-shop]").nth(i).scroll_into_view_if_needed(); click("[data-shop]", tick, pause=1.2, nth=i)
        click(".sheet button.btn >> nth=-1", tick, pause=1.2)

    def buy(tick):
        click("[data-close]", tick, pause=0.5) if F().locator("[data-close]").count() else None
        shop_pick("trench", tick); move(".verdict", tick); wait(2.5, tick)
        click("[data-try][data-with-cand]", tick, pause=4.0)
    scene("buy", buy)

    def skip(tick):
        PG[0].keyboard.press("Escape"); wait(0.5, tick)
        shop_pick("red trim", tick); move(".verdict", tick); wait(2.0, tick); F().locator(".cat-title").first.scroll_into_view_if_needed(); wait(1.0, tick)
    scene("skip", skip)

    def flag_pre(tick):  # quick, no cursor animation: nothing is being explained yet
        go("buy", tick, 0.6)
        if F().locator("[data-act=clear-cand]").count(): F().locator("[data-act=clear-cand]").click(); wait(0.4, tick)
        titles = F().locator("[data-shop]").all_inner_texts(); i = next(k for k, t in enumerate(titles) if "Sage green" in t)
        F().locator("[data-shop]").nth(i).click(); wait(0.9, tick)
        F().locator(".sheet button.btn >> nth=-1").click(); wait(0.7, tick)
        F().locator("[data-try][data-with-cand]").click(); wait(1.8, tick)
    def flag(tick):
        move("#steps li.warn", tick); wait(1.5, tick); move("#err", tick); wait(1.0, tick); move("[data-replace]", tick); wait(1.0, tick); move("[data-retry]", tick)
    scene("flag", flag, pre=flag_pre)

    def me_pre(tick):
        PG[0].keyboard.press("Escape"); wait(0.4, tick); go("me", tick, 0.8)
    def me(tick):
        click("[data-act=photo]", tick, pause=1.0); move("label.check", tick); wait(2.5, tick)
        PG[0].keyboard.press("Escape"); wait(0.6, tick)
        click("[data-act=sample-model]", tick, pause=2.0)
    scene("me", me, pre=me_pre)

    scene("api", lambda tick: card(API))
    scene("close", lambda tick: card(CLOSE), min_extra=1.5)
    cdp.send("Page.stopScreencast"); wait(0.3, lambda: None)
    ts0 = frames[0][0]
    T = now()
    b.close()

json.dump({"t0": t0, "T": T, "frames": frames, "scenes": scenes, "srt": srt}, open(os.path.join(OUT, "timing.json"), "w"))
# constant 30 fps from timestamped frames
lst = os.path.join(OUT, "frames.txt")
with open(lst, "w") as f:
    for k, (ts, fn) in enumerate(frames):
        nxt = frames[k + 1][0] if k + 1 < len(frames) else t0 + T  # a static screen sends no frames: hold the last one to the end
        f.write(f"file '{fn}'\nduration {max(0.001, nxt - ts):.4f}\n")
    f.write(f"file '{frames[-1][1]}'\n")
offset = frames[0][0] - t0  # both monotonic
audio_in, filt = [], []
for k, s in enumerate(scenes):
    audio_in += ["-i", os.path.join(OUT, f"tts_{s['id']}.mp3")]
    filt.append(f"[{k+1}:a]adelay={int(max(0, s['start'] - offset) * 1000)}:all=1[a{k}]")
filt.append("".join(f"[a{k}]" for k in range(len(scenes))) + f"amix=inputs={len(scenes)}:normalize=0[aout]")
subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", lst, *audio_in, "-filter_complex", ";".join(filt),
                "-map", "0:v", "-map", "[aout]", "-vf", "fps=30,scale=1920:1080:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-crf", "20", "-preset", "medium",
                "-c:a", "aac", "-b:a", "160k", "-shortest", os.path.join(OUT, "demo.mp4")], check=True)
def ts(x):
    x = max(0.0, x - offset); h, m = int(x // 3600), int(x % 3600 // 60); return f"{h:02d}:{m:02d}:{x % 60:06.3f}".replace(".", ",")
with open(os.path.join(OUT, "demo.srt"), "w") as f:
    for k, (a, b2, text) in enumerate(srt): f.write(f"{k+1}\n{ts(a)} --> {ts(b2)}\n{text}\n\n")
print("done", round(T, 1), "s, frames", len(frames))
