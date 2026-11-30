#!/usr/bin/env python3
"""Compress every figure in qb/data/figures.json (run after adding questions; safe to re-run).

Each figure is an SVG wrapper around one or more embedded PNGs. For each PNG this
  - flattens transparency onto white,
  - shrinks it to at most 640 px on the long side and 2x the size it is shown at (w, h),
  - reduces it to a 64-colour palette (diagrams are line art, no visible change),
  - re-saves it as an optimised PNG, keeping the result only if it is smaller.
The SVG size, w and h are untouched, so nothing moves on screen.
Usage: python3 tools/shrink_figures.py [qb/data/figures.json]

After it (or after any change to the questions or figures), run:
  python3 tools/split_figures.py      # the per-question figure files the site loads
  python3 tools/build_seo_pages.py    # the past-papers/ and topics/ pages, sitemap.xml
"""
import base64, io, json, re, sys
from PIL import Image

COLORS, CAP = 64, 640

def shrink(raw, w_decl, h_decl):
    im = Image.open(io.BytesIO(raw))
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA'); bg = Image.new('RGB', im.size, (255, 255, 255)); bg.paste(im, mask=im.split()[3]); im = bg
    im = im.convert('RGB')
    W, H = im.size
    s = min(1.0, CAP / W, CAP / H, (2.0 * w_decl) / W, (2.0 * h_decl) / H)
    if s < 1: im = im.resize((max(1, round(W * s)), max(1, round(H * s))), Image.LANCZOS)
    q = im.quantize(colors=COLORS, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    out = io.BytesIO(); q.save(out, 'PNG', optimize=True); b = out.getvalue()
    return b if len(b) < len(raw) else raw

def main(path):
    f = json.load(open(path, encoding='utf8')); before = after = 0
    for k, v in f.items():
        def fix(m):
            nonlocal before, after
            raw = base64.b64decode(m.group(2)); new = shrink(raw, v['w'], v['h']); before += len(raw); after += len(new)
            return 'href="data:image/png;base64,' + base64.b64encode(new).decode() + '"'
        v['svg'] = re.sub(r'href="data:image/(\w+);base64,([^"]+)"', fix, v['svg'])
    open(path, 'w', encoding='utf8').write(json.dumps(f, ensure_ascii=False))
    print('%d figures: images %.2f MB -> %.2f MB' % (len(f), before / 1e6, after / 1e6))

if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'qb/data/figures.json')
