#!/usr/bin/env python3
"""Build the static, crawlable pages of the site from the question data:

  past-papers/index.html               every paper, newest first
  past-papers/<paper>/index.html       one paper: every question, its options and answer (and mark scheme)
  topics/index.html                    every chapter of the syllabus
  topics/<chapter>/index.html          one chapter: every past paper question on it
  sitemap.xml, robots.txt              for search engines

The app itself (index.html) is one JavaScript page, so search engines only see one address. These pages
give every paper and chapter its own address, title, description and text. Figures and maths are filled in
by assets/seo.js in the browser (figures from qb/data/figs/, the same files the app uses).

Run after adding questions (after tools/split_figures.py). Safe to re-run; it rewrites these folders.
Usage: python3 tools/build_seo_pages.py
"""
import datetime, html, json, os, re, shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SITE_URL = 'https://avantidk.github.io/physics/'   # the published address of the site, ending in /
BRAND = 'PhyNik'
OG_IMAGE = SITE_URL + 'img/og-image.jpg'
TODAY = datetime.date.today().isoformat()

SESS = {'M/J': ('May/June', 'may-june'), 'O/N': ('Oct/Nov', 'oct-nov'), 'F/M': ('Feb/March', 'feb-march')}
COMPONENT = {'1': 'Paper 1, Multiple Choice (Core)', '2': 'Paper 2, Multiple Choice (Extended)',
             '3': 'Paper 3, Theory (Core)', '4': 'Paper 4, Theory (Extended)', '5': 'Paper 5, Practical Test', '6': 'Paper 6, Alternative to Practical'}


def esc(s):
    return html.escape(str(s), quote=True)


def slugify(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


def paper_info(code):
    """0625/21/M/J/25 -> parts used in titles and the address."""
    syl, comp, s1, s2, yy = code.split('/')
    sess, sslug = SESS.get(s1 + '/' + s2, (s1 + '/' + s2, slugify(s1 + s2)))
    year = 2000 + int(yy)
    return {
        'code': code, 'syl': syl, 'comp': comp, 'session': sess, 'year': year,
        'kind': COMPONENT.get(comp[0], 'Paper ' + comp[0]),
        'slug': f'{syl}-{comp}-{sslug}-{year}',
        'short': f'{syl}/{comp} {sess} {year}',
    }


def plain(s):
    """Maths and markers to readable text, for titles, descriptions and structured data."""
    s = re.sub(r'\{\{tbl:[^}]*\}\}', ' [table] ', str(s))
    s = re.sub(r'\{\{[^}]*\}\}', ' ', s)
    s = re.sub(r'\\frac\{([^{}]*)\}\{([^{}]*)\}', r'\1/\2', s)
    s = re.sub(r'\\(mathrm|mathit|mathbf|text|operatorname)\s*', '', s)
    s = s.replace('\\times', '×').replace('\\div', '÷').replace('\\degree', '°').replace('\\circ', '°').replace('\\Omega', 'Ω')
    s = s.replace('\\lambda', 'λ').replace('\\theta', 'θ').replace('\\rho', 'ρ').replace('\\Delta', 'Δ').replace('\\mu', 'μ').replace('\\alpha', 'α')
    s = s.replace('\\beta', 'β').replace('\\gamma', 'γ').replace('\\pi', 'π').replace('\\approx', '≈').replace('\\leq', '≤').replace('\\geq', '≥')
    s = re.sub(r'\\[()\[\]]', '', s)
    s = s.replace('\\ ', ' ').replace('\\,', ' ').replace('\\;', ' ')
    s = re.sub(r'\\[A-Za-z]+', '', s)
    s = s.replace('{', '').replace('}', '')
    return re.sub(r'\s+', ' ', s).strip()


def clip(s, n):
    s = plain(s)
    return s if len(s) <= n else s[:n - 1].rsplit(' ', 1)[0] + '…'


def rich(text, qid, figno):
    """Question text to HTML: one paragraph per line, tables, and figure slots that assets/seo.js fills in.
    Maths stays as \\( \\) for KaTeX. figno is a one-item list counting this question's figures."""
    out = []
    for line in str(text).split('\n'):
        t = line.strip()
        if not t:
            continue
        if t == '{{figure}}':
            figno[0] += 1
            key = qid if figno[0] == 1 else f'{qid}#{figno[0]}'
            out.append(f'<div class="fig" data-fig="{esc(key)}"><span>Diagram loading…</span></div>')
            continue
        m = re.fullmatch(r'\{\{tbl:(.*)\}\}', t, re.S)
        if m:
            rows = [r.split('\x1f') for r in m.group(1).split('\x1e')]
            body = ''.join('<tr>' + ''.join(f'<{"th" if i == 0 else "td"}>{esc(c)}</{"th" if i == 0 else "td"}>' for c in r) + '</tr>' for i, r in enumerate(rows))
            out.append(f'<div class="tblw"><table>{body}</table></div>')
            continue
        t = re.sub(r'\{\{[^}]*\}\}', '', t)
        mk = re.fullmatch(r'(.*?)\s*\[(\d+)\]', t)
        if mk and mk.group(1):
            out.append(f'<p class="mk"><span>{esc(mk.group(1))}</span> <b>[{mk.group(2)}]</b></p>')
        else:
            out.append(f'<p>{esc(t)}</p>')
    return '\n'.join(out)


def question_html(q, chapters, show_paper, show_chapter, num):
    qid = q['id']
    anchor = 'q' + str(q['qno'])
    tags = []
    if show_paper:
        p = paper_info(q['paper'])
        tags.append(f'<a class="tag paper" href="../../past-papers/{p["slug"]}/#{anchor}">{esc(p["short"])} Q{q["qno"]}</a>')
    if show_chapter and q.get('chapter_code') in chapters:
        c = chapters[q['chapter_code']]
        tags.append(f'<a class="tag ch" href="../../topics/{c["slug"]}/">{esc(c["chapter_code"])} {esc(c["chapter"])}</a>')
    if q.get('difficulty'):
        tags.append(f'<span class="tag lv lv-{esc(q["difficulty"])}">{esc(q["difficulty"])}</span>')
    if q.get('marks'):
        tags.append(f'<span class="tag">{esc(q["marks"])} marks</span>')
    figno = [0]
    body = rich(q['question'], qid, figno)
    opts = ''
    ans = ''
    if q.get('options'):
        lis = ''.join(f'<li><b>{"ABCDEF"[i]}</b> <span>{esc(o)}</span></li>' for i, o in enumerate(q['options']))
        opts = f'<ol class="opts" type="A">{lis}</ol>'
    if q['type'] == 'MCQ' and q.get('answer') in ('A', 'B', 'C', 'D') and q.get('options'):
        i = 'ABCD'.index(q['answer'])
        ans = f'<details class="ans"><summary>Show answer</summary><p><b>Answer: {q["answer"]}</b> &mdash; {esc(q["options"][i])}</p></details>'
    elif q.get('scheme'):
        rows = ''.join(f'<tr><td>{esc(r[0])}</td><td>{esc(r[1])}</td><td>{esc(r[2])}</td></tr>' for r in q['scheme'] if len(r) >= 3)
        ans = f'<details class="ans"><summary>Show mark scheme</summary><div class="tblw"><table><tr><th>Part</th><th>Marks</th><th>Answer</th></tr>{rows}</table></div></details>'
    head_id = f' id="{anchor}"' if show_chapter else ''
    return f'''<article class="q"{head_id}>
<div class="qh"><span class="qn">{num}</span><span class="qid">{esc(qid)}</span>{"".join(tags)}</div>
<div class="qt">{body}</div>
{opts}
{ans}
</article>'''


def ld(obj):
    return '<script type="application/ld+json">' + json.dumps(obj, ensure_ascii=False).replace('</', '<\\/') + '</script>'


def page(path, title, desc, h1, intro, main, crumbs, extra_ld=None, root='../../'):
    """path: folder relative to the site root ('' for none); crumbs: [(name, url-relative-to-root)]."""
    url = SITE_URL + path
    bl = {'@context': 'https://schema.org', '@type': 'BreadcrumbList', 'itemListElement': [
        {'@type': 'ListItem', 'position': i + 1, 'name': n, 'item': SITE_URL + u} for i, (n, u) in enumerate(crumbs)]}
    crumb_html = ' <span aria-hidden="true">›</span> '.join(
        (f'<a href="{root}{u}">{esc(n)}</a>' if i < len(crumbs) - 1 else f'<span aria-current="page">{esc(n)}</span>') for i, (n, u) in enumerate(crumbs))
    lds = ld(bl) + ''.join(ld(x) for x in (extra_ld or []))
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{esc(title)}</title>
<meta name="description" content="{esc(desc)}">
<link rel="canonical" href="{url}">
<meta name="robots" content="index,follow,max-image-preview:large">
<meta property="og:type" content="website">
<meta property="og:site_name" content="{BRAND}">
<meta property="og:title" content="{esc(title)}">
<meta property="og:description" content="{esc(desc)}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{OG_IMAGE}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="{esc(title)}">
<meta name="twitter:description" content="{esc(desc)}">
<meta name="twitter:image" content="{OG_IMAGE}">
<meta name="theme-color" content="#0c3d3b">
<link rel="icon" type="image/png" href="{root}img/icon.png">
<link rel="apple-touch-icon" href="{root}img/icon-180.png">
<link rel="stylesheet" href="{root}assets/seo.css">
{lds}
</head>
<body data-root="{root}">
<a class="skip" href="#main">Skip to content</a>
<header class="top"><div class="wrap">
<a class="brand" href="{root}"><img src="{root}img/icon.png" width="36" height="36" alt=""><span>Phy<b>Nik</b></span></a>
<nav aria-label="Main"><a href="{root}">Question Bank</a><a href="{root}past-papers/">Past Papers</a><a href="{root}topics/">Topics</a><a href="{root}#quiz">Quiz</a></nav>
</div></header>
<main id="main" class="wrap">
<nav class="crumbs" aria-label="Breadcrumb">{crumb_html}</nav>
<h1>{esc(h1)}</h1>
{intro}
{main}
</main>
<footer class="foot"><div class="wrap">
<p><a href="{root}">Question Bank</a> · <a href="{root}past-papers/">IGCSE Physics past papers</a> · <a href="{root}topics/">Physics topics</a> · <a href="{root}#quiz">Online quiz</a></p>
<p class="small">Questions are from Cambridge IGCSE Physics (0625) past papers, &copy; Cambridge University Press &amp; Assessment, shown here for practice. PhyNik is not affiliated with Cambridge.</p>
<p class="small">Made with <span aria-label="love">♥</span> by Nikhil</p>
</div></footer>
<script src="{root}assets/seo.js" defer></script>
</body>
</html>
'''


def cta(root, text, href):
    return f'<p class="cta"><a class="btn" href="{root}{href}">{esc(text)}</a></p>'


def write(rel, content):
    p = os.path.join(ROOT, rel)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, 'w', encoding='utf-8') as f:
        f.write(content)


def main():
    qs = json.load(open(os.path.join(ROOT, 'qb/data/pyq.json'), encoding='utf-8'))
    chs = json.load(open(os.path.join(ROOT, 'qb/data/chapters.json'), encoding='utf-8'))
    chapters = {}
    for c in sorted(chs, key=lambda c: c['order']):
        c = dict(c)
        c['slug'] = slugify(c['chapter_code'] + ' ' + c['chapter'])
        chapters[c['chapter_code']] = c
    live = [q for q in qs if q.get('options') or q['type'] != 'MCQ']   # leave out questions Cambridge withdrew (no options, no key)

    for d in ('past-papers', 'topics'):
        shutil.rmtree(os.path.join(ROOT, d), ignore_errors=True)
    urls = [('', '1.0')]

    # ---------- papers ----------
    papers = {}
    for q in qs:
        papers.setdefault(q['paper'], []).append(q)
    order = sorted(papers, key=lambda c: (paper_info(c)['year'], {'F/M': 1, 'M/J': 2, 'O/N': 3}.get('/'.join(c.split('/')[2:4]), 0), c), reverse=True)
    for code in order:
        p = paper_info(code)
        pq = sorted(papers[code], key=lambda q: q['qno'])
        n = len([q for q in pq if q.get('options') or q['type'] != 'MCQ'])
        mcq = pq[0]['type'] == 'MCQ'
        title = f'IGCSE Physics {p["syl"]}/{p["comp"]} {p["session"]} {p["year"]} {"MCQ " if mcq else "Theory "}Paper with {"Answers" if mcq else "Mark Scheme"} | {BRAND}'
        desc = (f'Cambridge IGCSE Physics {code}, {p["kind"]}, {p["session"]} {p["year"]}: all {n} questions '
                f'{"with answers" if mcq else "with the official mark scheme"}, chapter tags and difficulty levels. Practise free online.')
        chcount = {}
        for q in pq:
            if q.get('chapter_code') in chapters:
                chcount[q['chapter_code']] = chcount.get(q['chapter_code'], 0) + 1
        chips = ''.join(f'<a class="chip" href="../../topics/{chapters[c]["slug"]}/">{esc(c)} {esc(chapters[c]["chapter"])} <small>{k}</small></a>'
                        for c, k in sorted(chcount.items(), key=lambda x: chapters[x[0]]['order']))
        intro = (f'<p class="lead">{esc(p["kind"])} of Cambridge IGCSE Physics (0625), {esc(p["session"])} {p["year"]} series, paper code <b>{esc(code)}</b>. '
                 f'{n} questions, each tagged with its syllabus chapter and a difficulty level (L1 easy, L2 medium, L3 hard). '
                 f'{"Open a question&rsquo;s answer under it, or sit the whole paper as a timed test." if mcq else "The official mark scheme is under each question."}</p>'
                 + cta('../../', 'Take this paper as a timed quiz' if mcq else 'Open in the question bank', '#quiz' if mcq else '#pyqs')
                 + f'<h2>Chapters in this paper</h2><div class="chips">{chips}</div><h2>Questions</h2>')
        body = []
        for q in pq:
            if not q.get('options') and q['type'] == 'MCQ':
                body.append(f'<article class="q removed" id="q{q["qno"]}"><div class="qh"><span class="qn">{q["qno"]}</span><span class="qid">{esc(q["id"])}</span></div><p>{esc(q["question"])}</p></article>')
                continue
            h = question_html(q, chapters, False, True, q['qno'])
            body.append(h)
        quiz_ld = None
        if mcq:
            parts = []
            for q in pq:
                if q.get('answer') in ('A', 'B', 'C', 'D') and q.get('options') and '{{figure}}' not in q['question'] and '{{tbl' not in q['question']:
                    i = 'ABCD'.index(q['answer'])
                    parts.append({'@type': 'Question', 'eduQuestionType': 'Multiple choice', 'learningResourceType': 'Practice problem',
                                  'text': plain(q['question']),
                                  'suggestedAnswer': [{'@type': 'Answer', 'position': k, 'text': plain(o)} for k, o in enumerate(q['options']) if k != i],
                                  'acceptedAnswer': {'@type': 'Answer', 'position': i, 'text': plain(q['options'][i])}})
            if parts:
                quiz_ld = {'@context': 'https://schema.org', '@type': 'Quiz', 'name': f'IGCSE Physics {code} {p["session"]} {p["year"]}',
                           'about': {'@type': 'Thing', 'name': 'Physics'}, 'educationalLevel': 'IGCSE',
                           'educationalAlignment': [{'@type': 'AlignmentObject', 'alignmentType': 'educationalSubject', 'targetName': 'Physics'},
                                                    {'@type': 'AlignmentObject', 'alignmentType': 'educationalLevel', 'targetName': 'Cambridge IGCSE (0625)'}],
                           'hasPart': parts}
        rel = f'past-papers/{p["slug"]}/'
        write(rel + 'index.html', page(rel, title, desc, f'IGCSE Physics {code} — {p["session"]} {p["year"]}', intro, '\n'.join(body),
                                       [('Home', ''), ('Past Papers', 'past-papers/'), (p['short'], rel)], [quiz_ld] if quiz_ld else None))
        urls.append((rel, '0.8'))

    # ---------- papers hub ----------
    rows = []
    for year in sorted({paper_info(c)['year'] for c in order}, reverse=True):
        items = ''.join(f'<li><a href="{paper_info(c)["slug"]}/"><b>{esc(c)}</b> <span>{esc(paper_info(c)["session"])} {paper_info(c)["year"]} · {esc(paper_info(c)["kind"])} · {len(papers[c])} questions</span></a></li>'
                        for c in order if paper_info(c)['year'] == year)
        rows.append(f'<h2>{year} papers</h2><ul class="list">{items}</ul>')
    years = sorted({paper_info(c)['year'] for c in order})
    total = len(live)
    intro = (f'<p class="lead">{len(order)} Cambridge IGCSE Physics (0625) past papers from {years[0]} to {years[-1]} — Feb/March, May/June and Oct/Nov series — '
             f'with {total} questions, answers and chapter tags. Pick a paper to read it with answers, or sit it as a timed quiz.</p>'
             + cta('../', 'Practise papers as a timed quiz', '#quiz'))
    write('past-papers/index.html', page('past-papers/', f'IGCSE Physics 0625 Past Papers {years[0]}–{years[-1]} with Answers | {BRAND}',
                                         f'Free Cambridge IGCSE Physics 0625 past papers {years[0]}–{years[-1]}: {len(order)} papers and {total} questions with answers, '
                                         'sorted by year and series, each question tagged by chapter and difficulty.',
                                         'IGCSE Physics (0625) past papers with answers', intro, '\n'.join(rows),
                                         [('Home', ''), ('Past Papers', 'past-papers/')], root='../'))
    urls.append(('past-papers/', '0.9'))

    # ---------- chapters ----------
    bych = {}
    for q in live:
        bych.setdefault(q.get('chapter_code'), []).append(q)
    blocks = {}
    allc = [c for c in chapters.values() if bych.get(c['chapter_code'])]   # chapters with questions (the syllabus list also has A Level chapters)
    for c in allc:
        cq = sorted(bych.get(c['chapter_code'], []), key=lambda q: (-q['year'], q['paper'], q['qno']))
        blocks.setdefault(c['block'], []).append((c, len(cq)))
        if not cq:
            continue
        ys = sorted({q['year'] for q in cq})
        lv = {k: sum(1 for q in cq if q.get('difficulty') == k) for k in ('L1', 'L2', 'L3')}
        title = f'{c["chapter"]}: IGCSE Physics 0625 Past Paper Questions with Answers | {BRAND}'
        desc = (f'{len(cq)} Cambridge IGCSE Physics (0625) past paper questions on {c["chapter"]} ({c["chapter_code"]}, {c["block"].split(": ", 1)[-1]}) '
                f'from {ys[0]}–{ys[-1]}, with answers and difficulty levels. Practise free online.')
        intro = (f'<p class="lead"><b>{esc(c["chapter"])}</b> is chapter {esc(c["chapter_code"])} of the Cambridge IGCSE Physics (0625) syllabus, in '
                 f'{esc(c["block"])}. Below are all {len(cq)} past paper questions on it from {ys[0]} to {ys[-1]}, newest first: '
                 f'{lv["L1"]} easy (L1), {lv["L2"]} medium (L2) and {lv["L3"]} hard (L3). Each links to the paper it comes from.</p>'
                 + cta('../../', 'Make a quiz on this chapter', '#quiz') + '<h2>Questions</h2>')
        body = '\n'.join(question_html(q, chapters, True, False, i + 1) for i, q in enumerate(cq))
        k = allc.index(c)
        nav = '<nav class="pn" aria-label="Chapters">' + \
              (f'<a href="../{allc[k - 1]["slug"]}/">‹ {esc(allc[k - 1]["chapter_code"])} {esc(allc[k - 1]["chapter"])}</a>' if k > 0 else '<span></span>') + \
              (f'<a href="../{allc[k + 1]["slug"]}/">{esc(allc[k + 1]["chapter_code"])} {esc(allc[k + 1]["chapter"])} ›</a>' if k + 1 < len(allc) else '') + '</nav>'
        rel = f'topics/{c["slug"]}/'
        write(rel + 'index.html', page(rel, title, desc, f'{c["chapter"]} — IGCSE Physics past paper questions', intro, body + nav,
                                       [('Home', ''), ('Topics', 'topics/'), (c['chapter'], rel)]))
        urls.append((rel, '0.8'))

    secs = []
    for b, items in blocks.items():
        li = ''.join(f'<li><a href="{c["slug"]}/"><b>{esc(c["chapter_code"])} {esc(c["chapter"])}</b> <span>{n} questions</span></a></li>' for c, n in items)
        secs.append(f'<h2>{esc(b)}</h2><ul class="list">{li}</ul>')
    intro = (f'<p class="lead">Every chapter of the Cambridge IGCSE Physics (0625) syllabus, with all its past paper questions and answers. '
             f'{len(allc)} chapters, {total} questions.</p>' + cta('../', 'Open the question bank', ''))
    write('topics/index.html', page('topics/', f'IGCSE Physics 0625 Topic-wise Past Paper Questions | {BRAND}',
                                    f'Cambridge IGCSE Physics 0625 past paper questions sorted by topic: {len(allc)} chapters, {total} questions with answers, '
                                    'from motion and forces to space physics.',
                                    'IGCSE Physics (0625) questions by topic', intro, '\n'.join(secs),
                                    [('Home', ''), ('Topics', 'topics/')], root='../'))
    urls.append(('topics/', '0.9'))

    # ---------- sitemap and robots ----------
    sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    sm += [f'  <url><loc>{SITE_URL}{u}</loc><lastmod>{TODAY}</lastmod><priority>{pr}</priority></url>' for u, pr in urls]
    sm.append('</urlset>')
    write('sitemap.xml', '\n'.join(sm) + '\n')
    # crawlers read robots.txt only at the root of a domain: this one counts once the site has its own domain;
    # on a github.io/<repo>/ address, submit sitemap.xml in Google Search Console instead
    write('robots.txt', f'User-agent: *\nAllow: /\n\nSitemap: {SITE_URL}sitemap.xml\n')
    print(f'{len(order)} paper pages, {len(allc)} chapter pages, {len(urls)} URLs in sitemap.xml')


if __name__ == '__main__':
    main()
