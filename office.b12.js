/* Unkganit · editable Word and PowerPoint export.
   Text stays text and every formula is a native Office equation. */
(function (root) {
'use strict';
const M = () => root.MathDoc;
const NAVY = '1E8A86', GREY = '6B807F';
const LET = 'ABCD';

/* ---------- shared bits ---------- */
/* "match the lists" questions (List-I / List-II, Column I / Column II): intro + two lists, for every matching question whatever its type */
function MP(text) {
  const ls = String(text).split('\n'), HA = /^\s*(List|Column)[\s\-]*(I|1)\s*(\([^)]*\))?\s*:\s*(.*)$/i, HB = /^\s*(List|Column)[\s\-]*(II|2)\s*(\([^)]*\))?\s*:\s*(.*)$/i;
  let a = -1, b = -1, ma = null, mb = null;
  for (let k = 0; k < ls.length; k++) { if (a < 0) { ma = HA.exec(ls[k]); if (ma) a = k; } else if (b < 0) { mb = HB.exec(ls[k]); if (mb) b = k; } }
  if (a < 0 || b < 0) return null;
  const grp = r => { if (!r.length || !/^\(?([A-Za-z]|\d+|i{1,3}|iv|vi{0,3})[).]/.test(r[0]) && !/^\(([A-Za-z]|\d+|i{1,3}|iv|vi{0,3})\)/.test(r[0])) return r; const o = []; r.forEach(x => { if (/^\(([A-Za-z]|\d{1,2}|i{1,3}|iv|vi{0,3})\)/.test(x) || !o.length) o.push(x); else o[o.length - 1] += ' ' + x; }); return o; };
  const items = (inline, lines) => { const r = []; if (inline && inline.trim()) inline.split(/\s;\s+(?=\()/).forEach(x => { if (x.trim()) r.push(x.trim()); }); lines.forEach(l => { if (l.trim()) r.push(l.trim()); }); return grp(r); };
  const left = items(ma[4], ls.slice(a + 1, b)), right = items(mb[4], ls.slice(b + 1));
  if (!left.length || !right.length) return null;
  const lab = m => (m[1] + (/^list$/i.test(m[1]) ? '-' : ' ') + m[2]) + (m[3] ? ' ' + m[3] : '');
  return { pre: ls.slice(0, a).join('\n').trim(), head: [lab(ma), lab(mb)], left, right };
}
/* how many options per line: 4 if they fit, else 2 (A B / C D), else 1. W = usable width in twips */
function optPerLine(q, W) {
  if (!q.o.length) return 1;
  const mx = Math.max(...q.o.map(o => M().width(o)));
  for (const n of [4, 2]) if (mx <= (W / n / 210 - 2.1) * 0.92) return n;
  return 1;
}
function optLayout(q) { const L = q.o.map(o => M().width(o)); return q.o.length && Math.max(...L) <= 3.5 && L.reduce((x, y) => x + y, 0) <= 11 ? 'row' : 'col'; }
/* a figure in a box of at most mw x mh inches (keeps its shape, centred across the box width) */
function figFit(f, x, y, mw, mh) { let w = mw, h = w * f.h / f.w; if (h > mh) { h = mh; w = h * f.w / f.h; } return { x: x + (mw - w) / 2, y, w, h }; }
/* {{tbl:…}} lines (rows split by \x1e, cells by \x1f): the text without them + the tables */
function takeTables(text) { const TB = []; const t = String(text).split('\n').filter(l => { const m = /^\{\{tbl:([\s\S]*)\}\}$/.exec(l.trim()); if (m) { TB.push(m[1].split('\x1e').map(r => r.split('\x1f'))); return false; } return true; }).join('\n'); return { text: t, TB }; }
/* tables on a slide from y down, shrunk so they end above ymax; o = { face, color, line, fill, center } */
function addTables(s, TB, x, y, w, ymax, o) {
  TB.forEach((rows, ti) => {
    const nc = Math.max(1, ...rows.map(r => r.length)), room = Math.max(0.3, ymax - y) / (TB.length - ti); let fsT = nc > 2 ? 11 : 14, rh = nc > 2 ? 0.5 : 0.4;
    if (rows.length * rh > room) { const k = room / (rows.length * rh); rh *= k; fsT = Math.max(7, Math.floor(fsT * Math.max(k, 0.5))); }
    const bd = { type: 'solid', pt: 1, color: o.line };
    s.addTable(rows.map((r, ri) => Array.from({ length: nc }, (_, j) => ({ text: M().plainText(r[j] || ''), options: { fontFace: o.face, fontSize: fsT, color: o.color, bold: ri === 0, align: o.center ? 'center' : 'left', valign: 'middle', border: [bd, bd, bd, bd], margin: [0.03, 0.06, 0.03, 0.06], fill: ri === 0 ? { color: o.fill } : undefined } }))),
      { x, y, w, colW: Array(nc).fill(w / nc), rowH: Array(rows.length).fill(rh) });
    y += rows.length * rh + 0.25;
  });
  return y;
}
/* a safety net for every part written: characters XML 1.0 does not allow (C0 controls but tab / newline / CR, U+FFFE / U+FFFF) are dropped */
const BADXML = /[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g;
async function cleanZip(zip, re) { for (const name of Object.keys(zip.files)) { if (!re.test(name)) continue; const x = await zip.file(name).async('string'); BADXML.lastIndex = 0; if (BADXML.test(x)) zip.file(name, x.replace(BADXML, '')); } }
function chapterName(H, q) { const c = H.CHMAP.get(q.cc); return c ? c.n : ''; }

/* answer-key text: pages of the same sheet become one continuous line; a label only when there are several sheets */
function keyBlocks(keys) {
  const groups = [];
  keys.forEach(p => { const lab = String(p.badge || p.title).replace(/\s*·\s*Page \d+ of \d+$/, ''), g = groups[groups.length - 1], items = p.qs.map((q, i) => (i + 1 + (p.start || 0)) + '-' + M().plainText(q.a || '—')); if (g && g.lab === lab) g.items.push(...items); else groups.push({ lab, items }); });
  return groups.map(g => ({ lab: groups.length > 1 ? g.lab : '', line: g.items.join('    '), items: g.items }));
}

/* ---------- Word ---------- */
/* tall formulas inside a line of text (matrices, cases, chains of fractions) go on a line of their own, like in the PDF */
function boldParts(s) { const out = [], re = /\*\*([^*\n]+?)\*\*/g; let last = 0, m; s = String(s); while ((m = re.exec(s))) { if (m.index > last) out.push({ s: s.slice(last, m.index), b: false }); out.push({ s: m[1], b: true }); last = m.index + m[0].length; } if (last < s.length) out.push({ s: s.slice(last), b: false }); return out; }
function tall(s) {
  return String(s).replace(/\\\(([\s\S]+?)\\\)/g, (m, x) => ((/\\begin\{/.test(x) || ((x.match(/\\d?frac/g) || []).length >= 2 && x.length > 24)) ? '\\[' + x + '\\]' : m));
}
/* measure a question the way Word will lay it out: the same text and maths drawn off screen at the Word column width (px at 96 dpi) */
let MHOST = null;
function measureQ(q, stem, per, colTw, tag) {
  const K = root.katex, doc = root.document; if (!K || !doc) return 0;
  if (!MHOST) { MHOST = doc.createElement('div'); MHOST.style.cssText = 'position:absolute;left:-20000px;top:0;visibility:hidden;font:14px Calibri,Carlito,"Segoe UI",Arial,sans-serif;line-height:1.22'; doc.body.appendChild(MHOST); }
  const px = colTw / 15, esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');
  const html = s => M().split(s).map(p => { if (p.t === 'text') return esc(p.s).replace(/\*\*([^*]+?)\*\*/g, '<b>$1</b>'); try { return p.display ? '<div style="text-align:center;margin:3px 0 4px">' + K.renderToString(p.s, { displayMode: true, throwOnError: false }) + '</div>' : K.renderToString(p.s, { throwOnError: false }); } catch (e) { return esc(p.s); } }).join('');
  const opts = q.o.length ? '<div style="display:grid;grid-template-columns:repeat(' + per + ',1fr);margin-left:23px;row-gap:' + (q.o.some(o => /\\d?frac|\\begin/.test(o)) ? 8 : 2) + 'px">' + q.o.map((o, k) => '<div style="padding-right:4px"><b>(' + LET[k] + ')</b> ' + html(o) + '</div>').join('') + '</div>' : '<div style="height:7px"></div>';
  MHOST.style.width = px + 'px';
  MHOST.innerHTML = '<div style="padding-left:23px;margin-top:7px">' + html(stem) + '</div>' + (tag ? '<div style="font-size:11px;padding-left:23px">' + esc(tag) + '</div>' : '') + opts;
  return MHOST.offsetHeight;
}
async function buildDocx(D, JSZip, pages, H) {
  const none = { style: D.BorderStyle.NONE, size: 0, color: 'FFFFFF' };
  const FS = 21; // half-points: 10.5 pt
  const eqs = [];
  const mk = (tex, display) => { eqs.push({ tex, display }); return new D.TextRun({ text: '⟦E' + (eqs.length - 1) + '⟧', size: FS }); };
  const eq = tex => mk(tex, false), eqd = tex => mk(tex, true);
  const tr = (text, o) => new D.TextRun(Object.assign({ text, size: FS, font: 'Calibri' }, o || {}));
  function textRuns(s, o) {
    const lines = s.split('\n'), out = [];
    lines.forEach((ln, k) => { if (k) out.push(new D.TextRun(Object.assign({ break: 1, size: FS, font: 'Calibri' }, o || {}))); if (ln) boldParts(ln).forEach(bp => out.push(tr(bp.s, bp.b ? Object.assign({}, o, { bold: true }) : o))); });
    return out;
  }
  let curW = 4683;
  /* a ruled array (\begin{array}{|l|l|} ... \hline) becomes a real Word table, so its lines show */
  const ARR = /^\s*(?:\\def\\arraystretch\{[\d.]+\})?\s*\\begin\{array\}\{([^}]*)\}([\s\S]*)\\end\{array\}\s*$/;
  const isArr = t => { const m = ARR.exec(t); return !!(m && m[1].includes('|')); };
  /* a table cell: words in \text{...} stay ordinary text (so they wrap), only the maths between them is an equation */
  const cellMixed = c => ('\\(' + c.replace(/\\text(?:bf|rm)?\{([^{}]*)\}/g, (m, x) => '\\)' + x + '\\(') + '\\)').replace(/\\\(\s*(?:\\ |\\,|\;|\\quad|\s)*\\\)/g, ' ').replace(/^\s+|\s+$/g, '');
  function arrayTable(t, popt, out) {
    const m = ARR.exec(t), rows = m[2].split(/\\\\(?:\[[^\]]*\])?/).map(r => r.replace(/\\hline/g, '').trim()).filter(Boolean).map(r => r.split(/(?<!\\)&/).map(c => c.trim()));
    const nc = Math.max(...rows.map(r => r.length)), ind = (popt.indent && popt.indent.left) || 0, tw = curW - ind, cw = Math.floor(tw / nc);
    const bd = { style: D.BorderStyle.SINGLE, size: 4, color: '9AB8B7' }, cb = { top: bd, bottom: bd, left: bd, right: bd };
    out.push(new D.Table({ width: { size: cw * nc, type: D.WidthType.DXA }, columnWidths: Array(nc).fill(cw), layout: D.TableLayoutType.FIXED, indent: { size: ind, type: D.WidthType.DXA },
      rows: rows.map((r, ri) => new D.TableRow({ cantSplit: true, children: Array.from({ length: nc }, (_, j) => new D.TableCell({ width: { size: cw, type: D.WidthType.DXA }, borders: cb, margins: { top: 30, bottom: 30, left: 80, right: 60 }, shading: ri === 0 && /\\textbf/.test(r.join('')) ? { type: D.ShadingType.CLEAR, fill: 'EEF8F8', color: 'auto' } : undefined,
        children: r[j] ? blocks(cellMixed(r[j]), [], { spacing: { before: 0, after: 0 } }, ri === 0 && /\\textbf/.test(r[j]) ? { bold: true } : null) : [new D.Paragraph({ children: [] })] })) })) }));
    out.push(new D.Paragraph({ spacing: { before: 0, after: 60 }, children: [new D.TextRun({ text: '', size: 8 })] }));
  }
  /* one question part (stem or option) -> paragraphs; display maths gets its own paragraph */
  const TBLR = /^\{\{tbl:([\s\S]*)\}\}$/, tblRows = s => s.split('\x1e').map(r => r.split('\x1f'));
  const noT = s => String(s).replace(/(^|\n)\{\{tbl:[^\n]*\}\}/g, '$1x\nx\nx');   /* a table counts as about three lines when heights are estimated */
  function tblFromRows(rows, popt, out) {
    const nc = Math.max(...rows.map(r => r.length)), ind = (popt.indent && popt.indent.left) || 0, tw = curW - ind, cw = Math.floor(tw / nc);
    const bd = { style: D.BorderStyle.SINGLE, size: 4, color: '444444' }, cb = { top: bd, bottom: bd, left: bd, right: bd };
    out.push(new D.Table({ width: { size: cw * nc, type: D.WidthType.DXA }, columnWidths: Array(nc).fill(cw), layout: D.TableLayoutType.FIXED, indent: { size: ind, type: D.WidthType.DXA },
      rows: rows.map((r, ri) => new D.TableRow({ cantSplit: true, children: Array.from({ length: nc }, (_, j) => new D.TableCell({ width: { size: cw, type: D.WidthType.DXA }, borders: cb, margins: { top: 30, bottom: 30, left: 80, right: 60 }, shading: ri === 0 ? { type: D.ShadingType.CLEAR, fill: 'E8F0EF', color: 'auto' } : undefined,
        children: r[j] ? blocks(r[j], [], { spacing: { before: 0, after: 0 } }, ri === 0 ? { bold: true } : null) : [new D.Paragraph({ children: [] })] })) })) }));
    out.push(new D.Paragraph({ spacing: { before: 0, after: 60 }, children: [new D.TextRun({ text: '', size: 8 })] }));
  }
  function blocks(text, first, popt, runOpt) {
    if (/(^|\n)\{\{tbl:/.test(text)) {
      const out2 = []; let buf = [], first2 = first;
      text.split('\n').forEach(line => { const m = TBLR.exec(line.trim()); if (m) { if (buf.length) { out2.push(...blocks(buf.join('\n'), first2, popt, runOpt)); first2 = []; buf = []; } tblFromRows(tblRows(m[1]), popt, out2); first2 = []; } else buf.push(line); });
      if (buf.length) out2.push(...blocks(buf.join('\n'), first2, popt, runOpt));
      return out2;
    }
    const out = []; let cur = first.slice();
    let firstP = true;
    const flush = () => { if (cur.length) { const po = (!firstP && popt.indent && popt.indent.hanging) ? Object.assign({}, popt, { indent: { left: popt.indent.left } }) : popt; out.push(new D.Paragraph(Object.assign({ children: cur }, po))); firstP = false; } cur = []; };
    M().split(text).forEach(p => {
      if (p.t === 'text') textRuns(p.s, runOpt).forEach(r => cur.push(r));
      else if (p.display && isArr(p.s)) { flush(); firstP = false; arrayTable(p.s, popt, out); }
      else if (p.display) { flush(); firstP = false; out.push(new D.Paragraph({ children: [eqd(p.s)], spacing: { before: 40, after: 60 }, indent: popt.indent && { left: (popt.indent.left || 0) } })); }
      else { const t = p.s.replace(/\s+$/, ''); if (/[^=<>]=$/.test(t)) { cur.push(eq(t.slice(0, -1))); cur.push(tr(' =', runOpt)); } else cur.push(eq(p.s)); }
    });
    flush();
    return out;
  }
  const sections = [];
  const page = { size: { width: 11906, height: 16838 }, margin: { top: 640, bottom: 760, left: 700, right: 700, footer: 380 } };
  const W = 10506, COLW = 5023;
  const nob = { style: D.BorderStyle.NONE, size: 0, color: 'FFFFFF' }, nb = { top: nob, bottom: nob, left: nob, right: nob };
  const dppNo = p => { const m = /^DPP \d+/.exec(p.badge || ''); return m ? m[0] : ''; };
  /* pages that share a title become one document part with ONE header (no chapter or topic line repeated on every page) */
  const groups = [];
  pages.forEach(p => { const g = groups[groups.length - 1]; if (g && g.p.title === p.title && g.p.mode === p.mode) g.pages.push(p); else groups.push({ p, pages: [p] }); });
  /* rough height of a block in text lines (10.5 pt Calibri, column about 21 em wide) */
  const LINE_EM = 21;
  const texH = tex => { const rows = (tex.match(/\\\\/g) || []).length + 1; if (/\\begin\{/.test(tex)) return rows * 1.25 + 0.6; return 1 + ((tex.match(/\\d?frac/g) || []).length ? 1.3 : 0) + (/\\(int|sum|prod|lim)/.test(tex) ? 0.6 : 0); };
  const textH = (s, wEm) => { s = noT(s); let h = 0, em = 0, tall = 0; M().split(s).forEach(pt => { if (pt.t === 'math' && pt.display) { h += texH(pt.s) * Math.max(1, Math.ceil(M().width('\\(' + pt.s + '\\)') / wEm)) + 0.4; } else { em += M().width(pt.t === 'text' ? pt.s : '\\(' + pt.s + '\\)'); if (pt.t === 'math' && /\\d?frac|\\int|\\sum|\\lim|\\sqrt\{[^}]*\\frac/.test(pt.s)) tall++; } }); const ln = em ? Math.ceil(em / wEm) + (String(s).match(/\n/g) || []).length : 0; return h + ln + Math.min(tall, ln) * 0.7; };
  for (const G of groups) {
    const p = G.p, test = p.mode === 'test';
    const dt = p.date ? new Date(p.date + 'T00:00').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const items = []; G.pages.forEach(pg => pg.qs.forEach((q, i) => items.push({ q, n: i + 1 + (pg.start || 0), pg })));
    const dpps = [...new Set(G.pages.map(dppNo))];
    const hp = (children, align, after) => new D.Paragraph({ alignment: align, spacing: { before: 0, after: after || 0 }, children });
    const hc = (w, kidsP, va) => new D.TableCell({ width: { size: w, type: D.WidthType.DXA }, borders: nb, verticalAlign: va || D.VerticalAlign.BOTTOM, margins: { left: 0, right: 0, top: 0, bottom: 40 }, children: kidsP });
    const brand = H.logo ? [hp([new D.ImageRun({ data: H.logo.data, transformation: { width: Math.round(40 * H.logo.w / H.logo.h), height: 40 } })])] : [hp([new D.TextRun({ text: 'PhyNik', bold: true, color: NAVY, size: 28, font: 'Cambria' })])];
    /* exam name 18 pt bold, date 14 pt below it; Mathematics top right; footer Exam - Date left, page number right */
    const examName = p.pyq ? String(p.sub || '').replace(/\s*\u00b7\s*all topics$/, '') : p.title, dateLine = p.pyq ? p.title : (dpps.length > 1 ? '' : p.sub);
    const mid = [hp([new D.TextRun({ text: examName, bold: true, size: 36, font: 'Cambria' })], D.AlignmentType.CENTER, 20)].concat(dateLine ? [hp([new D.TextRun({ text: dateLine, size: 28, color: GREY, font: 'Calibri' })], D.AlignmentType.CENTER)] : []);
    const badge = p.kind === 'dpp' ? (dpps.length === 1 && dpps[0] ? dpps[0] : (dpps.filter(Boolean).length > 1 ? dpps.filter(Boolean)[0] + ' – ' + dpps.filter(Boolean).slice(-1)[0] : '')) : (p.pyq ? 'PYQ' : '');
    const right = [hp([new D.TextRun({ text: 'Physics', bold: true, size: 22, font: 'Calibri' })], D.AlignmentType.RIGHT)].concat(badge || dt ? [hp([new D.TextRun({ text: badge || dt, size: 19, font: 'Calibri' })], D.AlignmentType.RIGHT)] : []).concat(p.batch ? [hp([new D.TextRun({ text: p.batch, size: 19, font: 'Calibri' })], D.AlignmentType.RIGHT)] : []);
    const headTable = new D.Table({ width: { size: W, type: D.WidthType.DXA }, columnWidths: [2700, 5106, 2700], borders: { top: nob, bottom: nob, left: nob, right: nob, insideHorizontal: nob, insideVertical: nob },
      rows: [new D.TableRow({ children: [hc(2700, brand), hc(5106, mid), hc(2700, right)] })] });
    const rule = new D.Paragraph({ spacing: { before: 0, after: 0 }, border: { bottom: { style: D.BorderStyle.SINGLE, size: 18, color: NAVY, space: 1 } }, children: [] });
    const fi = { size: 18, font: 'Calibri' }, nq = items.length;
    const infoTxt = test ? ['Name: ______________________', 'Avanti ID: __________', nq + ' questions', 'Time: ' + p.mins + ' min', 'Max marks: ' + nq * p.pos + '  (+' + p.pos + ' / −' + p.neg + ')']
      : ['Name: ______________________', 'Date: ______________', nq + ' questions', 'Marks: ____ / ' + nq];
    const tabsAt = test ? [3000, 5100, 6700, 8300] : [3600, 6200, 8200];
    const info = new D.Paragraph({ spacing: { before: 100, after: 100 }, tabStops: tabsAt.map(pos => ({ type: D.TabStopType.LEFT, position: pos })), border: { bottom: { style: D.BorderStyle.SINGLE, size: 4, color: 'CBE0DF', space: 6 } }, children: infoTxt.flatMap((t, k) => [new D.TextRun(Object.assign({ text: t }, fi))].concat(k < infoTxt.length - 1 ? [new D.TextRun(Object.assign({ text: '\t' }, fi))] : [])) });
    const footer = new D.Footer({ children: [new D.Paragraph({ tabStops: [{ type: D.TabStopType.RIGHT, position: W }], border: { top: { style: D.BorderStyle.SINGLE, size: 4, color: 'CBE0DF', space: 4 } },
      children: [new D.TextRun({ text: p.pyq ? examName + ' - ' + dateLine : p.title, size: 16, color: GREY, font: 'Calibri' }), new D.TextRun({ text: '\tPage ', size: 16, color: GREY, font: 'Calibri' }), new D.TextRun({ children: [D.PageNumber.CURRENT], size: 16, color: GREY, font: 'Calibri' })] })] });
    const two = p.cols !== 1, colW = (two ? COLW : W) - 340, wEm = LINE_EM * colW / (COLW - 340);
    curW = colW + 340;
    /* every question -> its own list of blocks + an estimated height */
    const blocksOf = [];
    let lastHead = '', lastDpp = dppNo(G.pages[0]);
    items.forEach(({ q, n, pg }, idx) => {
      const kids = []; let h = 0.5, xh = 0;
      const dn = dppNo(pg);
      if (dn && dn !== lastDpp) { lastDpp = dn; kids.push(new D.Paragraph({ keepNext: true, spacing: { before: 160, after: 60 }, border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: NAVY, space: 2 } }, children: [new D.TextRun({ text: dn, bold: true, size: FS, color: NAVY, font: 'Calibri' })] })); h += 1.6; xh += 1.6; }
      if (q.head && q.head !== lastHead) { lastHead = q.head; kids.push(new D.Paragraph({ keepNext: true, spacing: { before: 120, after: 60 }, border: { bottom: { style: D.BorderStyle.SINGLE, size: 6, color: NAVY, space: 2 } }, children: [new D.TextRun({ text: q.head, bold: true, size: FS, color: NAVY, font: 'Calibri' })] })); h += 1.6; xh += 1.6; }
      const hint = q.t === 'MSQ' ? '(one or more options correct)' : '';
      const tag = p.tag ? H.tagText(q) : '';
      const numRun = new D.TextRun({ text: n + '.', bold: true, size: FS, color: NAVY, font: 'Calibri' });
      const mt = MP(q.q), stemTxt = tall(mt ? mt.pre : q.q).replace(/\s*\{\{figure\}\}\s*/g, '\n').replace(/^\n+|\n+$/g, '');
      let perM = q.o.length ? optPerLine(q, colW) : 1; if (perM > 2 && q.o.some(o => /\\d?frac|\\begin/.test(o))) perM = 2;
      const hasFig = q.f && H.figs && H.figs[q.i], rawStem = tall(mt ? mt.pre : q.q), fxi = rawStem.indexOf('{{figure}}');
      const inline = hasFig && fxi > 0 && rawStem.slice(fxi + 10).trim();   /* figure sits inside the stem: text, figure, rest of the text */
      const clean = s => s.replace(/\s*\{\{figure\}\}\s*/g, '\n').replace(/^\n+|\n+$/g, '');
      const figPara = (keep) => { const f = H.figs[q.i]; let w = Math.min(f.w, 230), fh = Math.round(f.h * w / f.w); if (fh > 210) { fh = 210; w = Math.round(f.w * fh / f.h); } return { para: new D.Paragraph({ indent: { left: 340 }, spacing: { before: 40, after: 40 }, keepNext: keep, children: [new D.ImageRun({ data: f.data, transformation: { width: w, height: fh } })] }), fh }; };
      let figDone = false;
      if (inline) {
        const pre = clean(rawStem.slice(0, fxi)), post = clean(rawStem.slice(fxi + 10));
        blocks(pre, [numRun, new D.TextRun({ text: '\t', size: FS })], { spacing: { before: 100, after: 40, line: 264, lineRule: D.LineRuleType.AUTO }, indent: { left: 340, hanging: 340 }, keepNext: true }, null).forEach(x => kids.push(x));
        const fp = figPara(true); kids.push(fp.para); h += fp.fh * 0.75 / 13.5 + 0.5; xh += fp.fh / 18 + 0.4; figDone = true;
        blocks(post, [], { spacing: { before: 40, after: 40, line: 264, lineRule: D.LineRuleType.AUTO }, indent: { left: 340 }, keepNext: true }, null).forEach(x => kids.push(x));
      } else blocks(stemTxt, [numRun, new D.TextRun({ text: '\t', size: FS })], { spacing: { before: 100, after: 40, line: 264, lineRule: D.LineRuleType.AUTO }, indent: { left: 340, hanging: 340 }, keepNext: true }, null).forEach(x => kids.push(x));
      h += textH(stemTxt, wEm);
      const tail = [hint, tag].filter(Boolean).join('  ');
      if (tail) { kids.push(new D.Paragraph({ spacing: { after: 20 }, indent: { left: 340 }, children: [new D.TextRun({ text: tail, italics: true, size: 16, color: GREY, font: 'Calibri' })], keepNext: !!q.o.length })); h += 0.8; }
      if (mt) {
        const wl = Math.max(...mt.left.map(x => M().width(x)), 2), wr = Math.max(...mt.right.map(x => M().width(x)), 2), fl = Math.min(0.7, Math.max(0.3, wl / (wl + wr)));
        const cwL = Math.floor(colW * fl), cwR = colW - cwL, cw = Math.floor(colW / 2), bd = { style: D.BorderStyle.SINGLE, size: 4, color: '9AB8B7' }, cb = { top: bd, bottom: bd, left: bd, right: bd };
        const cell = (text, head, right) => new D.TableCell({ width: { size: right ? cwR : cwL, type: D.WidthType.DXA }, borders: cb, margins: { top: 30, bottom: 30, left: 80, right: 60 }, shading: head ? { type: D.ShadingType.CLEAR, fill: 'EEF8F8', color: 'auto' } : undefined,
          children: text ? blocks(text, [], { spacing: { before: 0, after: 0 } }, head ? { bold: true } : null) : [new D.Paragraph({ children: [] })] });
        const rowsM = [new D.TableRow({ cantSplit: true, tableHeader: true, children: [cell(mt.head[0], true), cell(mt.head[1], true, true)] })];
        for (let r = 0; r < Math.max(mt.left.length, mt.right.length); r++) { rowsM.push(new D.TableRow({ cantSplit: true, children: [cell(mt.left[r] || ''), cell(mt.right[r] || '', false, true)] })); h += Math.max(textH(mt.left[r] || '', wEm / 2), textH(mt.right[r] || '', wEm / 2), 1) + 0.3; }
        kids.push(new D.Table({ width: { size: cwL + cwR, type: D.WidthType.DXA }, columnWidths: [cwL, cwR], layout: D.TableLayoutType.FIXED, indent: { size: 340, type: D.WidthType.DXA }, rows: rowsM }));
        kids.push(new D.Paragraph({ spacing: { before: 0, after: 60 }, children: [new D.TextRun({ text: '', size: 8 })], keepNext: !!q.o.length }));
        h += 1.6; xh += 1.6 + mt.left.length * 1.3;
      }
      if (hasFig && !figDone) { const fp = figPara(!!q.o.length); kids.push(fp.para); h += fp.fh * 0.75 / 13.5 + 0.5; xh += fp.fh / 18 + 0.4; }
      if (q.o.length) {
        const hasFrac = q.o.some(o => /\\d?frac|\\begin/.test(o));
        const per = perM;
        const labelRun = k => new D.TextRun({ text: '(' + LET[k] + ') ', bold: true, size: FS, font: 'Calibri' });
        const op = { spacing: { before: hasFrac ? 60 : 0, after: hasFrac ? 60 : 20, line: 264, lineRule: D.LineRuleType.AUTO } };
        if (per > 1) {
          const cw = Math.floor(colW / per), rows = [];
          for (let r = 0; r < q.o.length; r += per) {
            const cells = []; let rh = 1;
            for (let c = 0; c < per; c++) {
              const k = r + c, kidsC = k < q.o.length ? blocks(q.o[k], [labelRun(k)], op, null) : [new D.Paragraph({ children: [] })];
              if (k < q.o.length) rh = Math.max(rh, textH(q.o[k], wEm / per));
              cells.push(new D.TableCell({ width: { size: cw, type: D.WidthType.DXA }, borders: { top: none, bottom: none, left: none, right: none }, margins: { top: 0, bottom: 0, left: 0, right: 60 }, children: kidsC }));
            }
            rows.push(new D.TableRow({ cantSplit: true, children: cells })); h += rh + (hasFrac ? 0.4 : 0.15);
          }
          kids.push(new D.Table({ width: { size: cw * per, type: D.WidthType.DXA }, columnWidths: Array(per).fill(cw), layout: D.TableLayoutType.FIXED, indent: { size: 340, type: D.WidthType.DXA }, borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none }, rows }));
          kids.push(new D.Paragraph({ spacing: { before: 0, after: 40 }, children: [new D.TextRun({ text: '', size: 8 })] }));
        } else q.o.forEach((o, k) => { blocks(o, [labelRun(k)], Object.assign({}, op, { indent: { left: 700, hanging: 360 }, keepNext: k < q.o.length - 1 }), null).forEach(x => kids.push(x)); h += textH(o, wEm - 1) + 0.15; });
      } else { kids.push(new D.Paragraph({ spacing: { after: 100 }, children: [] })); h += 0.6; }
      const mh = measureQ(q, stemTxt, perM, colW, [q.t === 'MSQ' ? '(one or more options correct)' : '', p.tag ? H.tagText(q) : ''].filter(Boolean).join('  '));
      blocksOf.push({ kids, h: mh ? mh + xh * 18 : h * 18 });
    });
    const head = [headTable, rule, info];
    if (!two) { sections.push({ properties: { page }, footers: { default: footer }, children: head.concat(...blocksOf.map(b => b.kids)) }); continue; }
    /* two real Word columns: the questions flow down the left column and on into the right one, as Word lays them out
       (no estimated page breaks, so no empty space at the bottom of a column); keep-with-next holds each question together */
    sections.push({ properties: { page }, footers: { default: footer }, children: head });
    sections.push({ properties: { type: D.SectionType.CONTINUOUS, page, column: { count: 2, space: 400, separate: true, equalWidth: true } }, footers: { default: footer }, children: [].concat(...blocksOf.map(b => b.kids)) });
  }
  const keys = pages.filter(p => p.key);
  if (keys.length) sections.push({ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 720, bottom: 720, left: 720, right: 720 } } },
    children: [new D.Paragraph({ children: [new D.TextRun({ text: 'Answer key', bold: true, size: 30, font: 'Cambria', color: NAVY })] })].concat(keyBlocks(keys).flatMap(g => (g.lab ? [new D.Paragraph({ keepNext: true, spacing: { before: 160 }, children: [new D.TextRun({ text: g.lab, bold: true, size: 22 })] })] : []).concat([
      new D.Paragraph({ spacing: { before: 60 }, children: [new D.TextRun({ text: g.line, size: 22 })] })]))) });
  if (H.expl && H.expl.length) {
    const kids = [new D.Paragraph({ children: [new D.TextRun({ text: 'Explanations', bold: true, size: 30, font: 'Cambria', color: NAVY })] })];
    H.expl.forEach((e, k) => {
      if (e.lab && (k === 0 || H.expl[k - 1].lab !== e.lab)) kids.push(new D.Paragraph({ keepNext: true, spacing: { before: 160 }, children: [new D.TextRun({ text: e.lab, bold: true, size: 22 })] }));
      const t = tall(String(e.text).replace(/\s*\{\{figure\}\}\s*/g, '\n').replace(/^\n+|\n+$/g, ''));
      blocks(t, [new D.TextRun({ text: e.n + '.', bold: true, size: FS, color: NAVY, font: 'Calibri' }), new D.TextRun({ text: '\t', size: FS })], { spacing: { before: 100, after: 60, line: 264, lineRule: D.LineRuleType.AUTO }, indent: { left: 340, hanging: 340 } }, null).forEach(x => kids.push(x));
      if (e.fig) { const f = e.fig, w = Math.min(f.w, 260), fh = Math.round(f.h * w / f.w); kids.push(new D.Paragraph({ indent: { left: 340 }, spacing: { after: 80 }, children: [new D.ImageRun({ data: f.data, transformation: { width: w, height: fh } })] })); }
    });
    sections.push({ properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 720, bottom: 720, left: 720, right: 720 } } }, children: kids });
  }
  const doc = new D.Document({ sections });
  const raw = D.Packer.toBlob ? await (await D.Packer.toBlob(doc)).arrayBuffer() : await D.Packer.toBuffer(doc);
  const zip = await JSZip.loadAsync(raw), f = zip.file('word/document.xml');
  let xml = await f.async('string');
  xml = xml.replace(/<w:r>(?:(?!<\/w:r>)[\s\S])*?<w:t[^>]*>⟦E(\d+)⟧<\/w:t><\/w:r>/g, (all, id) => { const e = eqs[+id], sz = (/<w:sz w:val="(\d+)"/.exec(all) || [])[1]; return M().omml(e.tex, e.display, 'docx' + (sz ? '@' + sz : '')); });   /* equations at the size of the text around them */
  let nid = 0; xml = xml.replace(/(<(?:wp:docPr|pic:cNvPr)\b[^>]*?\bid=")\d+"/g, (m, a) => a + (++nid) + '"');   /* docx gives every picture id 1 / 0: make them unique */
  zip.file('word/document.xml', xml);
  await cleanZip(zip, /^(word\/[^/]+|docProps\/[^/]+)\.xml$/);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
}

/* ---------- PowerPoint ---------- */
async function buildPptx(PptxGenJS, JSZip, pages, H) {
  const pptx = new PptxGenJS(); pptx.layout = 'LAYOUT_WIDE';
  const eqs = [];
  const mathRun = (tex, display, opt) => { eqs.push({ tex, display }); return { text: '⟦M' + (eqs.length - 1) + '⟧', options: Object.assign({}, opt) }; };
  const p0 = pages[0], s0 = pptx.addSlide(); s0.background = { color: 'FDFAF1' };
  /* cover: logo, exam name with the date under it (PYQ papers), Mathematics top right */
  const cExam = p0.pyq ? String(p0.sub || '').replace(/\s*\u00b7\s*all topics$/, '') : p0.title;
  const cSub = p0.pyq ? p0.title : p0.kind === 'dpp' ? (pages.length > 1 ? 'DPP booklet \u00b7 ' + pages.length + ' pages' : p0.sub) : [p0.batch, p0.mins ? p0.mins + ' min' : ''].filter(Boolean).join(' \u00b7 ');
  if (H.logo && H.logo.dataUrl) s0.addImage({ data: H.logo.dataUrl, x: 0.7, y: 0.5, w: 0.75 * H.logo.w / H.logo.h, h: 0.75 });
  s0.addText('Physics', { x: 8.6, y: 0.55, w: 4.1, h: 0.6, fontFace: 'Calibri', bold: true, fontSize: 20, color: NAVY, align: 'right' });
  s0.addText(cExam, { x: 0.7, y: 2.4, w: 12, h: 1.2, fontFace: 'Cambria', bold: true, fontSize: 40, color: NAVY });
  if (cSub) s0.addText(cSub, { x: 0.7, y: 3.7, w: 12, h: 0.6, fontFace: 'Calibri', fontSize: 24, color: '3C3C3C' });
  function runs(text, opt) {
    const out = [];
    M().split(text).forEach(pt => {
      if (pt.t === 'text') { const ls = pt.s.split('\n'); ls.forEach((ln, k) => { if (k) out.push({ text: '\n', options: Object.assign({ breakLine: false }, opt) }); if (ln) boldParts(ln).forEach(bp => out.push({ text: bp.s, options: Object.assign({}, opt, bp.b ? { bold: true } : {}) })); }); }
      else { const t = pt.s.replace(/\s+$/, ''); if (/[^=<>]=$/.test(t)) { out.push(mathRun(t.slice(0, -1), false, opt)); out.push({ text: ' =', options: Object.assign({}, opt) }); } else out.push(mathRun(pt.s, false, opt)); }
    });
    return out;
  }
  for (const p of pages) for (let i = 0; i < p.qs.length; i++) {
    const q = Object.assign({}, p.qs[i], { q: String(p.qs[i].q).replace(/(^|\n)\{\{tbl:([^\n]*)\}\}/g, (m, a, t) => a + t.split('\x1e').map(r => r.split('\x1f').join('  |  ')).join('\n')) }), s = pptx.addSlide(); s.background = { color: 'FFFFFF' };
    s.addText('Q' + (i + 1 + (p.start || 0)), { x: 0.5, y: 0.3, w: 1.6, h: 0.6, fontFace: 'Calibri', bold: true, fontSize: 24, color: NAVY });
    const LVW = { L1: '16A34A', L2: 'CA8A04', L3: 'DC2626' }, lvl = LVW[q.d] ? q.d : '';  /* level box: L1 green, L2 yellow, L3 red */
    const meta = [p.kind === 'dpp' ? p.badge : '', chapterName(H, q), lvl ? '' : H.DIFF[q.d], H.tagText(q).replace(/[\[\]]/g, '')].filter(Boolean).join(' · ');
    s.addText(meta, { x: 2.2, y: 0.3, w: lvl ? 9.4 : 10.6, h: 0.6, fontFace: 'Calibri', fontSize: 13, color: GREY, align: 'right' });
    if (lvl) { s.addShape(pptx.ShapeType.roundRect, { x: 11.75, y: 0.4, w: 0.8, h: 0.4, fill: { type: 'none' }, line: { color: LVW[lvl], width: 1.5 }, rectRadius: 0.2 });
      s.addText(lvl, { x: 11.75, y: 0.4, w: 0.8, h: 0.4, fontFace: 'Calibri', bold: true, fontSize: 14, color: LVW[lvl], align: 'center', valign: 'middle', margin: 0 }); }
    const total = M().plainText(q.q).length + q.o.reduce((a, o) => a + M().plainText(o).length + 6, 0);
    const fs = total > 900 ? 14 : total > 600 ? 16 : total > 380 ? 18 : 20, base = { fontFace: 'Calibri', fontSize: fs, color: '141413' };
    const paras = [];
    const mt = MP(q.q);
    paras.push(runs(mt ? mt.pre : q.q, base).concat(q.t === 'MSQ' ? [{ text: '   (one or more options correct)', options: Object.assign({}, base, { italic: true, color: GREY, fontSize: fs - 4 }) }] : []));
    if (q.o.length) {
      if (optLayout(q) === 'row') paras.push([].concat(...q.o.map((o, k) => [{ text: (k ? '        ' : '') + '(' + LET[k] + ') ', options: Object.assign({}, base, { bold: true, color: '00C0AA' }) }].concat(runs(o, base)))));
      else q.o.forEach((o, k) => paras.push([{ text: '(' + LET[k] + ') ', options: Object.assign({}, base, { bold: true, color: '00C0AA' }) }].concat(runs(o, base))));
    }
    // pptxgenjs wants one flat run list; paragraph ends carry breakLine
    const flat = [];
    paras.forEach((pr, k) => { pr.forEach((r, j) => { const o = Object.assign({}, r.options); if (j === pr.length - 1 && k < paras.length - 1) o.breakLine = true; o.paraSpaceAfter = 8; flat.push({ text: r.text, options: o }); }); });
    const hasFig = q.f && H.figs && H.figs[q.i];
    if (mt) {
      const nTab = Math.max(mt.left.length, mt.right.length), bd = { type: 'solid', pt: 0.75, color: '9AB8B7' }, cellOpt = { fontFace: 'Calibri', fontSize: Math.min(fs, 16), color: '141413', border: [bd, bd, bd, bd], valign: 'middle' };
      const row = (a, b, head) => [a, b].map(t => ({ text: runs(t || ' ', Object.assign({}, cellOpt, head ? { bold: true } : {})), options: Object.assign({}, cellOpt, head ? { bold: true, fill: { color: 'EEF8F8' } } : {}) }));
      const rowsT = [row(mt.head[0], mt.head[1], true)]; for (let r = 0; r < nTab; r++) rowsT.push(row(mt.left[r], mt.right[r]));
      const pre = M().plainText(mt.pre).trim();
      const tw = hasFig ? 7.6 : 12.1;   /* a figure takes the right-hand side, as on the other slides */
      if (pre) s.addText(runs(mt.pre, base), { x: 0.6, y: 1.1, w: tw, h: 1.0, valign: 'top', margin: 4, fit: 'shrink' });
      s.addTable(rowsT, { x: 0.6, y: pre ? 2.2 : 1.2, w: tw, colW: [tw / 2, tw / 2] });
      if (q.o.length) { const of = []; q.o.forEach((opt, k) => { const pr = [{ text: '(' + LET[k] + ') ', options: Object.assign({}, base, { bold: true, color: '00C0AA' }) }].concat(runs(opt, base)); pr.forEach((r, j) => { const ro = Object.assign({}, r.options); if (j === pr.length - 1 && k < q.o.length - 1) ro.breakLine = true; of.push({ text: r.text, options: ro }); }); }); s.addText(of, { x: 0.6, y: 5.3, w: tw, h: 1.9, valign: 'top', margin: 4, fit: 'shrink' }); }
      if (hasFig) { const f = H.figs[q.i]; s.addImage(Object.assign({ data: f.dataUrl }, figFit(f, 8.5, 1.4, 4.4, 5.8))); }
      continue;
    }
    s.addText(flat, { x: 0.6, y: 1.1, w: hasFig ? 7.6 : 12.1, h: 5.9, valign: 'top', margin: 4, fit: 'shrink' });
    if (hasFig) { const f = H.figs[q.i]; s.addImage(Object.assign({ data: f.dataUrl }, figFit(f, 8.5, 1.4, 4.4, 5.8))); }
  }
  const keys = pages.filter(p => p.key);
  if (keys.length) {   /* the key wrapped into lines here (14 pt, about 0.5 em a character) and run on to more slides as needed */
    const KL = Math.floor(12 * 72 / 14 / 0.5 * 0.93), LPS = 21, lines = [];
    keyBlocks(keys).forEach(g => { if (g.lab) lines.push({ lab: g.lab, n: 1 }); let cur = ''; g.items.forEach(it => { const nx = cur ? cur + '    ' + it : it; if (cur && nx.length > KL) { lines.push({ t: cur, n: Math.ceil(cur.length / KL) }); cur = it; } else cur = nx; }); if (cur) lines.push({ t: cur, n: Math.ceil(cur.length / KL) }); });
    const kp = [[]]; let used = 0;
    lines.forEach(l => { if (kp[kp.length - 1].length && used + l.n + (l.lab ? 1 : 0) > LPS) { kp.push([]); used = 0; } kp[kp.length - 1].push(l); used += l.n; });
    kp.forEach((pl, k) => {
      const sk = pptx.addSlide(); sk.background = { color: 'FDFAF1' };
      sk.addText('Answer key' + (k ? ' (contd.)' : ''), { x: 0.7, y: 0.4, w: 12, h: 0.8, fontFace: 'Cambria', bold: true, fontSize: 32, color: NAVY });
      sk.addText(pl.map((l, j) => ({ text: l.lab || l.t, options: Object.assign(l.lab ? { bold: true, fontSize: 14, color: NAVY } : { fontSize: 14, color: '141413' }, j < pl.length - 1 ? { breakLine: true } : {}) })), { x: 0.7, y: 1.3, w: 12, h: 5.8, fontFace: 'Calibri', valign: 'top' });
    });
  }
  if (H.expl && H.expl.length) {
    const sh = pptx.addSlide(); sh.background = { color: 'FDFAF1' };
    sh.addText('Explanations', { x: 0.7, y: 2.9, w: 12, h: 1.2, fontFace: 'Cambria', bold: true, fontSize: 40, color: NAVY });
    for (const e of H.expl) {
      const s = pptx.addSlide(); s.background = { color: 'FFFFFF' };
      s.addText('Q' + e.n + ' \u00b7 Explanation', { x: 0.5, y: 0.3, w: 8, h: 0.6, fontFace: 'Calibri', bold: true, fontSize: 24, color: NAVY });
      const et = takeTables(e.text), side = e.fig || et.TB.length;   /* tables in an explanation are drawn as tables, on the right like a figure */
      const txt = et.text.replace(/\s*\{\{figure\}\}\s*/g, '\n').replace(/^\n+|\n+$/g, ''), L = M().plainText(txt).length, fs = L > 1100 ? 12 : L > 800 ? 14 : L > 500 ? 16 : 18;
      s.addText(runs(txt, { fontFace: 'Calibri', fontSize: fs, color: '141413' }), { x: 0.6, y: 1.1, w: side ? 7.6 : 12.1, h: 5.9, valign: 'top', margin: 4, fit: 'shrink' });
      const fb = e.fig ? figFit(e.fig, 8.5, 1.4, 4.4, et.TB.length ? 2.8 : 5.8) : null;
      if (fb) s.addImage(Object.assign({ data: e.fig.dataUrl }, fb));
      if (et.TB.length) addTables(s, et.TB, 8.5, 1.4 + (fb ? fb.h + 0.3 : 0), 4.4, 7.2, { face: 'Calibri', color: '141413', line: '9AB8B7', fill: 'EEF8F8' });
    }
  }
  const buf = await pptx.write({ outputType: 'arraybuffer' });
  const zip = await JSZip.loadAsync(buf);
  const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006', NS_A14 = 'http://schemas.microsoft.com/office/drawing/2010/main', NS_M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
  const re = /<a:r>((?:(?!<\/a:r>)[\s\S])*?)<a:t>⟦M(\d+)⟧<\/a:t><\/a:r>/g;
  for (const name of Object.keys(zip.files)) {
    if (!/^ppt\/slides\/slide\d+\.xml$/.test(name)) continue;
    let xml = await zip.file(name).async('string');
    if (xml.indexOf('⟦M') < 0) continue;
    xml = xml.replace(re, (all, rpr, id) => {
      const e = eqs[+id], sz = (/\bsz="(\d+)"/.exec(rpr) || [])[1], inner = M().omml(e.tex, false, 'pptx' + (sz ? '@' + sz : '')).replace('<m:oMath>', '<m:oMath xmlns:m="' + NS_M + '">');
      const fb = '<a:r>' + rpr.replace(/<a:rPr/, '<a:rPr').trim() + '<a:t>' + M().esc(M().toText(e.tex)) + '</a:t></a:r>';
      return '<mc:AlternateContent xmlns:mc="' + NS_MC + '"><mc:Choice xmlns:a14="' + NS_A14 + '" Requires="a14"><a14:m>' + inner + '</a14:m></mc:Choice><mc:Fallback>' + fb + '</mc:Fallback></mc:AlternateContent>';
    });
    zip.file(name, xml);
  }
  await cleanZip(zip, /^(ppt\/slides\/slide\d+|docProps\/[^/]+)\.xml$/);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}

/* ---------- PowerPoint: one PYQ chapter, black slides (c12 PYQ PPTX) ---------- */
async function buildCwPptx(PptxGenJS, JSZip, d, H) {
  const BLACK = '000000', NAVYC = '1B413E', CORAL = 'E8573E', TEAL = '2A9D8F', GRAYC = '9CAFAE', LIME = '9BE15D', YEL = 'F4D35E', WHITE = 'FFFFFF', GREEN = '4ADE80', RED = 'EF4444'; const LVC = { L1: GREEN, L2: YEL, L3: RED };  /* level pill: L1 green, L2 yellow, L3 red */
  const FH = 'Georgia', FB = 'Arial', FM = 'Cambria Math', FQ = 'Times New Roman';
  const QFS = 24, CARD_MAX = 5.25;
  const pptx = new PptxGenJS(); pptx.layout = 'LAYOUT_WIDE';
  const eqs = [];
  const mathRun = (tex, opt) => { eqs.push({ tex, color: opt.color, sz: opt.fontSize }); return { text: '⟦M' + (eqs.length - 1) + '⟧', options: Object.assign({}, opt) }; };
  function runs(text, base, mathColor) {
    const out = [];
    M().split(text).forEach(pt => {
      if (pt.t === 'text') pt.s.split('\n').forEach((ln, k) => { if (k) out.push({ text: '\n', options: Object.assign({ breakLine: false }, base) }); if (ln) boldParts(ln).forEach(bp => out.push({ text: bp.s, options: Object.assign({}, base, bp.b ? { bold: true } : {}) })); });
      else out.push(mathRun(pt.s.replace(/\s+$/, ''), Object.assign({}, base, { color: mathColor || base.color })));
    });
    return out;
  }
  /* question text: the maths asked for (the quantity to find) is yellow, given maths lime, words white */
  const FIND = /(find|evaluate|value of|determine|compute|calculate|prove|show that|what is|hence)/i, EQW = /^\s*(is|are|equals?|equal to)\b/i;
  function qRuns(text, base) {
    const parts = M().split(text);
    const pure = parts.length === 1 && parts[0].t !== 'text';
    const yel = parts.map((pt, i) => {
      if (pt.t === 'text') return false;
      if (pure) return true;
      const prev = parts[i - 1], next = parts[i + 1];
      return !!((prev && prev.t === 'text' && FIND.test(prev.s.slice(-40))) || (next && next.t === 'text' && EQW.test(next.s)));
    });
    if (!pure && !yel.some(Boolean)) for (let i = parts.length - 1; i >= 0; i--) if (parts[i].t !== 'text') { yel[i] = true; break; }
    const out = [];
    parts.forEach((pt, i) => {
      if (pt.t === 'text') pt.s.split('\n').forEach((ln, k) => { if (k) out.push({ text: '\n', options: Object.assign({ breakLine: false }, base) }); if (ln) boldParts(ln).forEach(bp => bp.s.split(/(\((?:I|II|III|IV|V)\))/).forEach(g => { if (!g) return; out.push({ text: g, options: Object.assign({}, base, bp.b ? { bold: true } : {}, /^\((?:I|II|III|IV|V)\)$/.test(g) ? { color: YEL, bold: true } : {}) }); })); });
      else out.push(mathRun(pt.s.replace(/\s+$/, ''), Object.assign({}, base, { color: yel[i] ? YEL : LIME })));
    });
    return out;
  }
  /* height of a line of text with maths, in inches: stacked fractions, roots and powers make a line taller; width comes from the maths width model, so stacked maths is not over-counted */
  const hEm = nodes => { let h = 1; nodes.forEach(n => { let v = 1; switch (n.k) {
    case 'frac': v = 0.75 * (hEm(n.n) + hEm(n.d)) + 0.15; break;
    case 'rad': v = hEm(n.e) + 0.15; break;
    case 'nary': v = Math.max(1.7, hEm(n.e)); break;
    case 'grp': case 'delim': case 'acc': case 'bar': case 'gchr': v = hEm(n.e); break;
    case 'box': v = hEm(n.e) + 0.2; break;
    case 'over': case 'under': v = hEm(n.e) + 0.6 * hEm(n.lim); break;
    case 'script': case 'pre': v = hEm(n.e) + (n.sup ? 0.45 : 0) + (n.sub ? 0.25 : 0); break;
    case 'mat': v = n.rows.length * 1.15; break; }
    h = Math.max(h, v); }); return h; };
  /* simulate PowerPoint's wrapping: words and equations fill lines up to the box width, a line is as tall as its tallest equation (at least 1.2 line heights). Calibrated on real PowerPoint screenshots (20pt: plain line 0.31in, stacked-fraction line 0.6in). Returns inches. */
  const textH = (text, fs, boxW) => {
    const limit = boxW * 72 / fs * 0.985;
    let total = 0, cur = 0, h = 1.2;
    const flush = () => { total += h; cur = 0; h = 1.2; };
    M().split(text).forEach(p => {
      if (p.t === 'text') p.s.split('\n').forEach((seg, k) => { if (k) flush(); seg.split(/(\s+)/).forEach(tok => { if (!tok) return; const w = tok.length * 0.5; if (cur + w > limit && /\S/.test(tok)) flush(); cur += w; }); });
      else {
        const w = M().width('\\(' + p.s + '\\)'); let ht = 1.2; try { ht = Math.max(1.2, hEm(M().parse(p.s))); } catch (e) { /* plain height */ }
        if (cur + w > limit && cur > 0) flush(); cur += w; h = Math.max(h, ht);
      }
    });
    flush(); return total * fs / 72;
  };
  /* options side by side: 4 per row if they fit, else 2, else 1 */
  function optRows(q, fs, cw) {
    const n = q.o.length; if (!n) return [];
    const wid = k => (M().width('(' + LET[k] + ') ') + M().width(q.o[k])) * fs / 72;
    const fits = ix => ix.reduce((a, k) => a + wid(k), 0) * 1.05 + (ix.length - 1) * 2.4 * fs / 72 <= cw - 0.95;
    const idx = [...Array(n).keys()];
    for (const per of [4, 2, 1]) {
      const chunks = []; for (let i = 0; i < n; i += per) chunks.push(idx.slice(i, i + per));
      if (chunks.every(fits)) return chunks;
    }
    return idx.map(k => [k]);
  }
  const card = (s, x, y, w, h, color) => s.addShape(pptx.ShapeType.roundRect, { x, y, w, h, fill: { color }, line: { type: 'none' }, rectRadius: 0.1 });
  /* the slide after each question: empty, except that it carries the answer (same spot where the question slide used to show it) */
  const ansBox = (sl, q) => sl.addText([{ text: 'Ans: ', options: { bold: true, fontFace: FB, fontSize: 16, color: GRAYC } }].concat(runs(ansText(q), { fontFace: FB, fontSize: 16, color: GRAYC }, GRAYC)), { x: 0.5, y: 6.6, w: 6, h: 0.5, valign: 'middle', margin: 0 });
  const blank = (q, n) => {
    if (q && q.ms && q.ms.length) { schemeSlides(q, n); return; }   /* theory: the official mark scheme, over as many slides as it needs */
    const b = pptx.addSlide(); b.background = { color: BLACK }; if (q) ansBox(b, q);
  };
  function schemeSlides(q, n) {
    const FS = 14, W = 12.3, rowsH = q.ms.map(rw => textH('(' + rw[0] + ')  [' + rw[1] + ']  ' + rw[2], FS, W - 0.3) + 0.14), MAXH = 5.9;
    let k = 0, page = 0;
    while (k < q.ms.length) {
      let used = 0; const from = k;
      while (k < q.ms.length && (used + rowsH[k] <= MAXH || k === from)) { used += rowsH[k]; k++; }
      const s = pptx.addSlide(); s.background = { color: BLACK }; page++;
      s.addText('Q' + n + '  \u00b7  Mark scheme' + (q.mk ? ' (' + q.mk + ' marks)' : '') + (page > 1 ? ' (contd.)' : ''), { x: 0.5, y: 0.3, w: 12.3, h: 0.6, fontFace: FB, bold: true, fontSize: 20, color: CORAL });
      const flat = [];
      q.ms.slice(from, k).forEach((rw, j, arr) => {
        const pr = [{ text: rw[0] + '  ', options: { bold: true, fontFace: FB, fontSize: FS, color: TEAL } }, { text: '[' + rw[1] + ']  ', options: { fontFace: FB, fontSize: FS, color: GRAYC } }].concat(runs(rw[2], { fontFace: FQ, fontSize: FS, color: WHITE }, WHITE));
        pr.forEach((x, jj) => { const o = Object.assign({}, x.options); if (jj === pr.length - 1 && j < arr.length - 1) o.breakLine = true; o.paraSpaceAfter = 8; flat.push({ text: x.text, options: o }); });
      });
      s.addText(flat, { x: 0.5, y: 1.0, w: W, h: MAXH + 0.2, valign: 'top', margin: 0 });
    }
  }
  const yrs = Object.keys(d.years).map(Number).sort((a, b) => a - b);
  const chNum = d.cc ? d.cc.replace(/^[A-Za-z]+/, '') : '';
  const clLabel = d.clLabel || 'CLASS ' + d.cl, chLabel = d.chLabel || 'CHAPTER ' + chNum, kindLabel = d.kindLabel || (d.bucketName + ' PYQs');
  const yearLabel = d.year === 'all' ? (yrs.length ? 'All years · ' + yrs[0] + '–' + yrs[yrs.length - 1] : 'All years') : String(d.year);
  function leftBlock(s, big, bigColor, bigSize) {
    s.addShape(pptx.ShapeType.roundRect, { x: 0.6, y: 0.6, w: clLabel.length > 8 ? 2.4 : 1.6, h: 0.42, fill: { type: 'none' }, line: { color: CORAL, width: 1.5 }, rectRadius: 0.2 });
    s.addText(clLabel, { x: 0.6, y: 0.6, w: clLabel.length > 8 ? 2.4 : 1.6, h: 0.42, fontFace: FB, bold: true, fontSize: 13, color: CORAL, align: 'center', valign: 'middle', charSpacing: 3 });
    s.addText(chLabel, { x: 0.6, y: 1.55, w: 7.6, h: 0.4, fontFace: FB, bold: true, fontSize: 16, color: TEAL, charSpacing: 3 });
    s.addText(d.chapter, { x: 0.6, y: 2.0, w: 7.6, h: 1.9, fontFace: FH, bold: true, fontSize: 44, color: WHITE, valign: 'top', lineSpacingMultiple: 0.9 });
    s.addShape(pptx.ShapeType.rect, { x: 0.6, y: 4.05, w: 0.9, h: 0.07, fill: { color: CORAL }, line: { type: 'none' } });
    if (big) s.addText(big, { x: 0.6, y: 4.35, w: 7.6, h: 1.2, fontFace: FH, bold: true, fontSize: bigSize || 54, color: bigColor || CORAL, valign: 'top' });
  }
  /* 1. cover */
  { const s = pptx.addSlide(); s.background = { color: BLACK }; leftBlock(s, '', WHITE);
    s.addText('YEAR', { x: 0.6, y: 4.35, w: 3, h: 0.3, fontFace: FB, bold: true, fontSize: 12, color: GRAYC, charSpacing: 3 });
    s.addText(yearLabel, { x: 0.6, y: 4.65, w: 7.6, h: 0.5, fontFace: FB, bold: true, fontSize: 22, color: WHITE });
    s.addText('QUESTIONS', { x: 0.6, y: 5.3, w: 3, h: 0.3, fontFace: FB, bold: true, fontSize: 12, color: GRAYC, charSpacing: 3 });
    s.addText(d.count + ' · ' + kindLabel, { x: 0.6, y: 5.6, w: 7.6, h: 0.5, fontFace: FB, bold: true, fontSize: 22, color: WHITE });
    card(s, 8.9, 1.55, 3.8, 4.4, NAVYC);
    s.addText(String(d.count), { x: 8.9, y: 2.6, w: 3.8, h: 1.4, fontFace: FH, bold: true, fontSize: 88, color: CORAL, align: 'center' });
    s.addText('questions', { x: 8.9, y: 4.1, w: 3.8, h: 0.5, fontFace: FB, fontSize: 18, color: WHITE, align: 'center' });
    if (d.logo) { const lw = 2.4; s.addImage({ data: d.logo.dataUrl, x: 13.33 - 0.5 - lw, y: 0.4, w: lw, h: lw * d.logo.h / d.logo.w }); } }
  if (!d.noFront) {
  /* 2. contents: every topic, zero when it has no question */
  { const s = pptx.addSlide(); s.background = { color: BLACK };
    s.addText(d.chapter, { x: 0.5, y: 0.3, w: 12.3, h: 0.7, fontFace: FH, bold: true, fontSize: 30, color: WHITE });
    s.addText('CONTENTS · ' + d.topics.length + ' TOPICS', { x: 0.5, y: 0.95, w: 12.3, h: 0.35, fontFace: FB, bold: true, fontSize: 13, color: CORAL, charSpacing: 3 });
    /* one grid: every card has the same size, rows line up across columns, topics run down the left column first. 20pt when every name fits; type shrinks (or a third column is added) only when a name would not fit */
    const nT = d.topics.length, gap = 0.12, top = 1.45, avail = 5.7, GW = 12.33;
    let G = null;
    for (const [fs, cols] of [[20, 2], [18, 2], [18, 3], [16, 3], [14, 3]]) {
      const rows = Math.max(1, Math.ceil(nT / cols)), cwid = (GW - (cols - 1) * 0.2) / cols, nameW = cwid - 1.25;
      const chAvail = Math.min(1.0, (avail - (rows - 1) * gap) / rows);
      const need = Math.max(0.45, ...d.topics.filter(t => String(t.name).length <= 70).map(t => Math.max(1, Math.ceil(String(t.name).length * fs * 0.52 / 72 / nameW)) * fs * 1.2 / 72 + 0.16));
      G = { fs, cols, rows, cwid, nameW, ch: chAvail };
      if (need <= chAvail) break;
    }
    d.topics.forEach((t, i) => { const c = Math.floor(i / G.rows), r = i % G.rows, x = 0.5 + c * (G.cwid + 0.2), y = top + r * (G.ch + gap);
      card(s, x, y, G.cwid, G.ch, NAVYC);
      s.addText(String(i + 1).padStart(2, '0'), { x: x + 0.12, y, w: 0.65, h: G.ch, fontFace: FH, bold: true, fontSize: G.fs + 2, color: CORAL, valign: 'middle', margin: 0 });
      let nf = G.fs; while (nf > 12 && Math.max(1, Math.ceil(String(t.name).length * nf * 0.52 / 72 / G.nameW)) * nf * 1.2 / 72 + 0.12 > G.ch) nf -= 1;
      s.addText(t.name, { x: x + 0.85, y, w: G.nameW, h: G.ch, fontFace: FB, fontSize: nf, color: WHITE, valign: 'middle', margin: 0 });
      s.addText(String(t.n), { x: x + G.cwid - 0.55, y, w: 0.45, h: G.ch, fontFace: FB, bold: true, fontSize: G.fs, color: t.n ? TEAL : GRAYC, align: 'right', valign: 'middle', margin: 0 }); });
    if (!d.topics.length) s.addText('No topics', { x: 0.5, y: 1.5, w: 6, h: 0.5, fontFace: FB, fontSize: 16, color: WHITE }); }
  /* 3. year-wise stats, from 2020 */
  { const s = pptx.addSlide(); s.background = { color: BLACK };
    s.addText('Questions per year', { x: 0.5, y: 0.3, w: 12.3, h: 0.7, fontFace: FH, bold: true, fontSize: 30, color: WHITE });
    s.addText(d.chapter + ' · ' + (d.kindLabel ? d.kindLabel : d.bucketName) + ' · 2020 onwards', { x: 0.5, y: 0.95, w: 12.3, h: 0.35, fontFace: FB, bold: true, fontSize: 13, color: CORAL, charSpacing: 2 });
    const first = 2020, last = yrs.length ? yrs[yrs.length - 1] : 0;
    if (last >= first) {
      const labels = [], values = [];
      for (let y = first; y <= last; y++) { labels.push(String(y)); values.push(d.years[y] || 0); }
      s.addChart(pptx.ChartType.bar, [{ name: 'Questions', labels, values }], { x: 0.4, y: 1.5, w: 12.5, h: 5.6, barDir: 'col', chartColors: [CORAL], showValue: labels.length <= 30, dataLabelColor: WHITE, dataLabelFontSize: 10, dataLabelFontFace: FB, catAxisLabelColor: WHITE, catAxisLabelFontSize: 10, catAxisLabelFontFace: FB, catAxisLabelRotate: labels.length > 14 ? -45 : 0, valAxisLabelColor: GRAYC, valAxisLabelFontSize: 10, valGridLine: { color: '2A2A2A', size: 0.5 }, catGridLine: { style: 'none' }, showLegend: false, barGapWidthPct: 60, plotArea: { fill: { color: BLACK } } });
    } else s.addText('No questions from 2020 onwards.', { x: 0.5, y: 1.5, w: 12, h: 0.5, fontFace: FB, fontSize: 16, color: WHITE }); }
  }
  /* 4+. one question per slide, followed by a blank slide */
  const ansText = q => /^[A-D](,\s*[A-D])*$/.test(q.a || '') ? q.a.split(/,\s*/).map(l => '(' + l + ')').join(', ') : (q.a || '—');
  const exam0 = d.bucket === 'Main' ? ['JEE MAINS', GREEN] : d.bucket === 'KCET' ? ['KCET', 'F472B6'] : d.bucket === 'IAT' ? ['IAT', '2F7D6D'] : d.bucket === 'NDA' ? ['NDA', 'F59E0B'] : ['JEE ADVANCED', RED];
  const examOf = q => d.perQ ? (q.s === 'P' ? (q.e === 'Main' ? ['JEE MAINS', GREEN] : q.e === 'KCET' ? ['KCET', 'F472B6'] : q.e === 'IAT' ? ['IAT', '2F7D6D'] : q.e === 'NDA' ? ['NDA', 'F59E0B'] : ['JEE ADVANCED', RED]) : ['PRACTICE · ' + String(q.pb || 'AVANTI').toUpperCase(), TEAL]) : exam0;
  /* a question that does not fit: type shrinks step by step to 12 pt; still too long, it runs on to "(contd.)" slides (never below the Ans line) */
  const QFSS = [24, 22, 20, 18, 16], QFSS_T = [20, 18, 16, 15, 14], QLIM = 5.44, GAPQ = 0.083;   /* smallest type 16 pt (theory 14 pt): beyond that the rest goes on a (contd.) slide */
  const qPieces = t => { const out = []; M().split(t).forEach(p => { if (p.t === 'text') out.push(...(p.s.match(/\s*\S+\s*|\s+/g) || [])); else out.push(p.display ? '\\[' + p.s + '\\]' : '\\(' + p.s + '\\)'); }); return out; };
  /* blocks: {t, stem|k|pre} paragraphs (split at words and equations), {row} table rows (split between rows, header repeated). Returns the slides' blocks, each with its height */
  function qPaginate(blocks, hOf, wOf) {
    const pages = [[]], queue = blocks.slice(); let room = QLIM + GAPQ;
    const next = () => { pages.push([]); room = QLIM + GAPQ; };
    while (queue.length) {
      const b = queue.shift(), pg = pages[pages.length - 1], w = wOf(pages.length - 1);
      if (b.row) { const need = b.h + b.after + (pg.some(x => x.row) ? 0 : b.hh); if (need <= room || !pg.length) { pg.push(Object.assign({}, b, { hgt: need })); room -= need; } else { next(); queue.unshift(b); } continue; }
      const h = hOf(b, w); if (h <= room) { pg.push(Object.assign({}, b, { hgt: h })); room -= h; continue; }
      const pcs = qPieces(b.t), part = n => Object.assign({}, b, { t: pcs.slice(0, n).join('').replace(/\s+$/, ''), last: n >= pcs.length && b.last !== false });
      let lo = 0, hi = pcs.length - 1;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (hOf(part(mid), w) <= room) lo = mid; else hi = mid - 1; }
      if (!lo && pg.length) { next(); queue.unshift(b); continue; }
      const n = Math.max(1, lo), pb = part(n); pg.push(Object.assign(pb, { hgt: hOf(pb, w) }));
      if (n < pcs.length) queue.unshift(Object.assign({}, b, { t: pcs.slice(n).join('').replace(/^\s+/, ''), first: false }));
      next();
    }
    return pages.filter(p => p.length);
  }
  d.qs.forEach((q0, i) => {
    const tq = takeTables(q0.q), TB = tq.TB, q = Object.assign({}, q0, { q: tq.text });
    const exam = examOf(q), practice = d.perQ && q.s !== 'P';
    const pm = d.meta[q.i] || {}, pStr = String(pm.paper || q.p || '');
    const dm = /\d{1,2} [A-Za-z]{3} \d{4}/.exec(pStr), sd = /^(\d{4})-(\d{2})-(\d{2})/.exec(pm.sort_date || '');
    const date = dm ? dm[0] : sd && sd[2] !== '00' ? new Date(+sd[1], +sd[2] - 1, +sd[3]).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
    const shift = pStr.replace(/\d{1,2} [A-Za-z]{3} \d{4}/, '').replace(/IIT-JEE|JEE (Main|Advanced)|AIEEE|KCET|IAT/g, '').replace(/\b(19|20)\d{2}\b/g, '').replace(/\s+/g, ' ').trim();
    const when = [date || (q.y ? String(q.y) : 'Year not printed'), shift].filter(Boolean).join(' · ');
    const head = contd => {
      const s = pptx.addSlide(); s.background = { color: BLACK };
      const pillText = (practice ? exam[0] : q._lab ? q._lab : exam[0] + ' · ' + when) + (q.mk ? ' · ' + q.mk + ' marks' : '') + (contd ? ' · contd.' : ''), pillW = Math.min(8.2, 0.5 + pillText.length * 0.135);
      s.addShape(pptx.ShapeType.roundRect, { x: 0.5, y: 0.3, w: 1.05, h: 0.42, fill: { type: 'none' }, line: { color: CORAL, width: 2 }, rectRadius: 0.1 });
      s.addText('Ques', { x: 0.5, y: 0.3, w: 1.05, h: 0.42, fontFace: FH, bold: true, fontSize: 20, color: WHITE, align: 'center', valign: 'middle', margin: 0 });
      s.addShape(pptx.ShapeType.roundRect, { x: 1.7, y: 0.3, w: pillW, h: 0.42, fill: { type: 'none' }, line: { color: exam[1], width: 1.25 }, rectRadius: 0.21 });
      s.addText(pillText, { x: 1.7, y: 0.3, w: pillW, h: 0.42, fontFace: FB, bold: true, fontSize: 16, margin: 0, color: exam[1], align: 'center', valign: 'middle' });
      /* level pill (L1 / L2 / L3), outline only, Arial bold 16pt, right after the exam pill */
      const lvl = /^L[123]$/.test(q.d || '') ? q.d : '', lvX = 1.7 + pillW + 0.15, lvW = 0.8;
      if (lvl) {
        s.addShape(pptx.ShapeType.roundRect, { x: lvX, y: 0.3, w: lvW, h: 0.42, fill: { type: 'none' }, line: { color: LVC[lvl], width: 1.25 }, rectRadius: 0.21 });
        s.addText(lvl, { x: lvX, y: 0.3, w: lvW, h: 0.42, fontFace: FB, bold: true, fontSize: 16, color: LVC[lvl], align: 'center', valign: 'middle', margin: 0 });
      }
      const tpX = Math.max(8.0, (lvl ? lvX + lvW : 1.7 + pillW) + 0.2);
      if (!d.noTopic && tpX < 12.6) s.addText(q._t || '', { x: tpX, y: 0.3, w: 12.83 - tpX, h: 0.5, fontFace: FB, bold: true, fontSize: 14, color: YEL, align: 'right', valign: 'middle', fit: 'shrink' });
      return s;
    };
    const hasFig = q.f && H.figs && H.figs[q.i], FGS = [], SUBJ = q.t === 'Subjective';
    if (hasFig) { FGS.push(H.figs[q.i]); for (let k = 2; H.figs[q.i + '#' + k]; k++) FGS.push(H.figs[q.i + '#' + k]); }
    const blockX = 61 / 72, fullW = 924 / 72 - blockX, blockW = (hasFig || TB.length ? 8.4 : 924 / 72) - blockX, TOP = 68 / 72;
    /* list labels in the stem ((I), (II), (1), (2) ...) start their own line, like a list; maths is left alone */
    const QT = q.q.split(/(\\\([\s\S]*?\\\))/).map((seg, i) => i % 2 ? seg : seg.replace(/\s*(\((?:I{1,3}|IV|V|VI)\)|\([1-9]\))(?=\s)/g, (m, lab, off) => (off === 0 && i === 0) ? m : '\n' + lab)).join('').replace(/\s*\{\{figure\}\}\s*/g, '\n').replace(/^\n+|\n+$/g, '');
    const mtc = MP(q.q), HINT = '   (one or more options correct)';
    const bdc = { type: 'solid', pt: 1, color: '9CAFAE' };
    const lab = b => b.k !== undefined && b.first !== false ? '(' + LET[b.k] + ') ' : '';
    /* the blocks of the question at font size fs: words of the stem, the match table's rows, the options */
    const mkBlocks = fs => {
      const out = [], fsT = Math.max(Math.min(14, fs), fs - 2), colW = blockW / 2;
      if (mtc) {
        if (mtc.pre) out.push({ t: mtc.pre, pre: true, gap: 0.15 });
        const hH = textH(mtc.head[0] + ' ' + mtc.head[1], fsT, colW - 0.25) + 0.16, nT = Math.max(mtc.left.length, mtc.right.length);
        for (let r = 0; r < nT; r++) out.push({ row: [mtc.left[r], mtc.right[r]], h: Math.max(textH(mtc.left[r] || ' ', fsT, colW - 0.25), textH(mtc.right[r] || ' ', fsT, colW - 0.25)) + 0.16, after: r === nT - 1 ? 0.15 : 0, hh: hH, fsT });
      } else if (SUBJ) {   /* theory: the text is cut where each figure belongs, so a figure sits on the slide of the line that refers to it */
        String(q.q).split(/\s*\{\{figure\}\}\s*/).forEach((seg, k) => {
          const ls = seg.split('\n').map(x => x.trim()).filter(Boolean);
          ls.forEach((ln, j) => { const m = /^(.*?)\s*\[(\d+)\]\s*$/.exec(ln); out.push({ t: root.__boldLab ? root.__boldLab(m && m[1] ? m[1] : ln) : (m && m[1] ? m[1] : ln), mk: m && m[1] ? m[2] : '', stem: true, gap: GAPQ, figAfter: j === ls.length - 1 && k < FGS.length ? k : undefined }); });   /* marks go to the right edge, bold */
          if (!ls.length && k < FGS.length) out.push({ t: ' ', stem: true, gap: GAPQ, figAfter: k });
        });
      } else out.push({ t: QT, stem: true, gap: GAPQ });
      (q.o || []).forEach((o, k) => out.push({ t: o, k, gap: GAPQ }));
      return out;
    };
    const hOf = fs => (b, w) => textH(lab(b) + b.t + (b.stem && b.last !== false && q.t === 'MSQ' ? HINT : ''), fs, b.mk && b.last !== false ? w - MKW : w) * 1.1 + b.gap;   /* 10 % spare, so PowerPoint's wider letters never push text off the slide */
    const MKW = 0.8, FSL = q.t === 'Subjective' ? QFSS_T : QFSS;   /* theory: width kept free at the right for the bold marks */
    let fs = FSL.find(f => f <= (mtc ? 22 : QFS)), P;
    for (const f of FSL) { if (f > (mtc ? 22 : QFS)) continue; fs = f; P = qPaginate(mkBlocks(fs), hOf(fs), k => (mtc || !k ? blockW : fullW)); if (P.length === 1) break; }
    const base = { fontFace: FQ, fontSize: fs, color: WHITE };
    P.forEach((pg, pi) => {
      const s = head(pi > 0), w = mtc || !pi ? blockW : fullW; let y = TOP;
      const lb = pg[pg.length - 1], tot = pg.reduce((a, b) => a + b.hgt, 0) - (lb.row ? lb.after : lb.gap);
      s.addShape(pptx.ShapeType.rect, { x: 0.5, y: TOP, w: 6 / 72, h: tot, fill: { color: CORAL }, line: { type: 'none' } });
      for (let j = 0; j < pg.length;) {
        if (pg[j].row) {   /* consecutive rows: one table with the header row on top */
          const rs = []; while (j < pg.length && pg[j].row) rs.push(pg[j++]);
          const fsT = rs[0].fsT, colW = blockW / 2, cellT = (t, hd) => ({ text: runs(t || ' ', { fontFace: FQ, fontSize: fsT, color: WHITE, bold: !!hd }, WHITE), options: { fontFace: FQ, fontSize: fsT, color: WHITE, bold: !!hd, border: [bdc, bdc, bdc, bdc], valign: 'middle', margin: [0.04, 0.08, 0.04, 0.08], fill: hd ? { color: '262626' } : undefined } });
          s.addTable([[cellT(mtc.head[0], true), cellT(mtc.head[1], true)]].concat(rs.map(r => [cellT(r.row[0]), cellT(r.row[1])])), { x: blockX, y, w: colW * 2, colW: [colW, colW], rowH: [rs[0].hh].concat(rs.map(r => r.h)) });
          y += rs.reduce((a, r) => a + r.hgt, 0); continue;
        }
        const ps = []; while (j < pg.length && !pg[j].row) ps.push(pg[j++]);
        if (SUBJ) {   /* theory: every line is its own box, with the marks in a bold box at the right edge of the same line */
          ps.forEach(b => {
            const hasMk = b.mk && b.last !== false, bw = hasMk ? w - MKW : w, hh = b.hgt - b.gap;
            const pr = qRuns(b.t, base).map(x => ({ text: x.text, options: Object.assign({}, x.options, { paraSpaceAfter: 0 }) }));
            s.addText(pr, { x: blockX, y, w: bw, h: hh + 0.05, valign: 'top', margin: 0 });
            if (hasMk) s.addText('[' + b.mk + ']', { x: blockX + w - MKW + 0.05, y, w: MKW - 0.05, h: Math.min(hh + 0.05, 0.6), align: 'right', valign: 'top', margin: 0, fontFace: base.fontFace, fontSize: base.fontSize, bold: true, color: WHITE });
            y += b.hgt;
          });
          continue;
        }
        const flat = [];
        ps.forEach((b, k) => {
          const pr = b.k !== undefined ? (b.first !== false ? [{ text: '(' + LET[b.k] + ') ', options: Object.assign({}, base, { bold: true, color: '3BFFEC' }) }] : []).concat(runs(b.t, base, WHITE)) : qRuns(b.t, base);
          if (b.stem && b.last !== false && q.t === 'MSQ') pr.push({ text: HINT, options: Object.assign({}, base, { italic: true, color: GRAYC, fontSize: Math.max(12, fs - 4) }) });
          pr.forEach((r, jj) => { const o = Object.assign({}, r.options); if (jj === pr.length - 1 && k < ps.length - 1) o.breakLine = true; o.paraSpaceAfter = 6; flat.push({ text: r.text, options: o }); });
        });
        const hh = ps.reduce((a, b) => a + b.hgt, 0);
        s.addText(flat, { x: blockX, y, w, h: hh - ps[ps.length - 1].gap + 0.1, valign: 'top', margin: 0 }); y += hh;
      }
      {
        /* figures on the right: theory questions show those that belong to this slide (stacked), others the first figure on the first slide */
        const pf = SUBJ ? pg.filter(b => b.figAfter !== undefined && b.last !== false).map(b => FGS[b.figAfter]).filter(Boolean) : (!pi && hasFig ? [FGS[0]] : []);
        if (pf.length || (!pi && TB.length)) {
          const availH = TB.length && !pi ? 3.6 : 7.1 - TOP, gF = 0.15, capH = (availH - (pf.length - 1) * gF) / Math.max(1, pf.length);   /* capped so it stays on the slide (and leaves room for a table under it) */
          let fy = TOP; pf.forEach(f => { const fb = figFit(f, 9.1, fy, 3.7, capH); s.addImage(Object.assign({ data: f.dataUrl }, fb)); fy += fb.h + gF; });
          if (!pi && TB.length) addTables(s, TB, 8.9, pf.length ? fy + 0.15 : TOP, 4.0, 7.1, { face: FQ, color: WHITE, line: '9CAFAE', fill: '262626', center: true });
        }
      }
    });
    blank(q, i + 1);
  });
  /* answer key (d.key): question number + answer, numbered 1, 2, 3 ... as the slides run, a heading for each topic when there are several; before the explanations */
  if (d.key && d.qs.some(q => !(q.ms && q.ms.length))) {   /* theory questions have their own mark-scheme slides, so they are not in this grid */
    const fsK = 16, groups = []; d.qs.forEach((q, i) => { if (q.ms && q.ms.length) return; const g = groups[groups.length - 1], t = q._t || ''; if (g && g.t === t) g.items.push(i); else groups.push({ t, items: [i] }); });
    const heads = groups.length > 1 && groups.some(g => g.t);
    const cellW = Math.min(12.33, Math.max(1.5, ...d.qs.map((q, i) => (String(i + 1).length + 1) * 0.6 * fsK / 72 + M().width(ansText(q)) * fsK / 72 + 0.35)));
    const cols = Math.max(1, Math.min(8, Math.floor((12.33 + 0.12) / (cellW + 0.12)))), cw = (12.33 - (cols - 1) * 0.12) / cols, RH = 0.46, HH = 0.42, Y0 = 1.45, YMAX = 7.1;
    let s = null, y = 0, page = 0;
    const newSlide = () => { s = pptx.addSlide(); s.background = { color: BLACK }; page++;
      s.addText('Answer key' + (page > 1 ? ' (contd.)' : ''), { x: 0.5, y: 0.3, w: 12.3, h: 0.7, fontFace: FH, bold: true, fontSize: 30, color: WHITE });
      s.addText(d.chapter + ' · ' + d.qs.length + ' questions', { x: 0.5, y: 0.95, w: 12.3, h: 0.35, fontFace: FB, bold: true, fontSize: 13, color: CORAL, charSpacing: 3 }); y = Y0; };
    newSlide();
    groups.forEach(g => {
      if (heads) { if (y + HH + RH > YMAX && y > Y0) newSlide(); s.addText(g.t || 'Other questions', { x: 0.5, y, w: 12.33, h: HH - 0.06, fontFace: FB, bold: true, fontSize: 14, color: TEAL, charSpacing: 2, valign: 'middle', margin: 0 }); y += HH; }
      for (let r = 0; r < g.items.length; r += cols) {
        if (y + RH > YMAX) newSlide();
        g.items.slice(r, r + cols).forEach((qi, c) => { const x = 0.5 + c * (cw + 0.12);
          card(s, x, y, cw, RH - 0.08, NAVYC);
          s.addText([{ text: (qi + 1) + '  ', options: { fontFace: FH, bold: true, fontSize: fsK, color: CORAL } }].concat(runs(ansText(d.qs[qi]), { fontFace: FB, bold: true, fontSize: fsK, color: WHITE }, WHITE)), { x: x + 0.1, y, w: cw - 0.15, h: RH - 0.08, valign: 'middle', margin: 0 }); });
        y += RH;
      }
    });
  }
  if (d.expl && d.expl.length) {
    { const s = pptx.addSlide(); s.background = { color: BLACK }; s.addText('Explanations', { x: 0.5, y: 2.6, w: 12.33, h: 1.6, fontFace: FH, bold: true, fontSize: 60, color: CORAL, align: 'center', valign: 'middle' }); }
    for (const e of d.expl) {
      const s = pptx.addSlide(); s.background = { color: BLACK };
      s.addText('Q' + e.n + '  \u00b7  Explanation', { x: 0.5, y: 0.3, w: 9, h: 0.6, fontFace: FB, bold: true, fontSize: 20, color: CORAL });
      const et = takeTables(e.text), side = e.fig || et.TB.length;   /* tables drawn as tables, on the right like a figure */
      const txt = et.text.replace(/\s*\{\{figure\}\}\s*/g, '\n').replace(/^\n+|\n+$/g, ''), L = M().plainText(txt).length, fs = L > 1100 ? 12 : L > 800 ? 14 : L > 500 ? 16 : 18;
      s.addText(runs(txt, { fontFace: FQ, fontSize: fs, color: WHITE }, LIME), { x: 0.6, y: 1.1, w: side ? 7.6 : 12.1, h: 5.9, valign: 'top', margin: 4, fit: 'shrink' });
      const fb = e.fig ? figFit(e.fig, 8.5, 1.4, 4.4, et.TB.length ? 2.8 : 5.8) : null;
      if (fb) s.addImage(Object.assign({ data: e.fig.dataUrl }, fb));
      if (et.TB.length) addTables(s, et.TB, 8.5, 1.4 + (fb ? fb.h + 0.3 : 0), 4.4, 7.2, { face: FQ, color: WHITE, line: '9CAFAE', fill: '262626', center: true });
    }
  }
  /* last: closing slide */
  { const s = pptx.addSlide(); s.background = { color: BLACK };
    s.addShape(pptx.ShapeType.roundRect, { x: 4.17, y: 0.9, w: 5.0, h: 0.42, fill: { type: 'none' }, line: { color: CORAL, width: 1.5 }, rectRadius: 0.2 });
    s.addText(clLabel + '  ·  ' + chLabel, { x: 4.17, y: 0.9, w: 5.0, h: 0.42, fontFace: FB, bold: true, fontSize: 13, color: CORAL, align: 'center', valign: 'middle', charSpacing: 2 });
    s.addText('Thank you', { x: 0.5, y: 1.9, w: 12.33, h: 1.9, fontFace: FH, bold: true, fontSize: 72, color: CORAL, align: 'center', valign: 'middle' });
    s.addShape(pptx.ShapeType.rect, { x: 6.17, y: 4.0, w: 1.0, h: 0.07, fill: { color: CORAL }, line: { type: 'none' } });
    s.addText(d.chapter, { x: 0.5, y: 4.3, w: 12.33, h: 0.8, fontFace: FH, bold: true, fontSize: 30, color: WHITE, align: 'center', valign: 'middle' });
    s.addText(kindLabel + ' · ' + d.count + ' questions', { x: 0.5, y: 5.1, w: 12.33, h: 0.5, fontFace: FB, fontSize: 16, color: GRAYC, align: 'center' });
    s.addText('- PhyNik', { x: 0.5, y: 6.7, w: 12.33, h: 0.4, fontFace: FB, fontSize: 12, color: GRAYC, align: 'center', charSpacing: 2 }); }
  const buf = await pptx.write({ outputType: 'arraybuffer' });
  const zip = await JSZip.loadAsync(buf);
  const NS_MC = 'http://schemas.openxmlformats.org/markup-compatibility/2006', NS_A14 = 'http://schemas.microsoft.com/office/drawing/2010/main', NS_M = 'http://schemas.openxmlformats.org/officeDocument/2006/math';
  const re = /<a:r>((?:(?!<\/a:r>)[\s\S])*?)<a:t>⟦M(\d+)⟧<\/a:t><\/a:r>/g;
  for (const name of Object.keys(zip.files)) {
    if (!/^ppt\/slides\/slide\d+\.xml$/.test(name)) continue;
    let xml = await zip.file(name).async('string');
    if (xml.indexOf('⟦M') < 0) continue;
    xml = xml.replace(re, (all, rpr, id) => {
      const e = eqs[+id], sz = (/\bsz="(\d+)"/.exec(rpr) || [])[1];
      let inner = M().omml(e.tex, false, 'pptx' + (sz ? '@' + sz : '')).replace('<m:oMath>', '<m:oMath xmlns:m="' + NS_M + '">');
      inner = inner.replace(/<a:rPr\b[^>]*>/g, m0 => m0 + '<a:solidFill><a:srgbClr val="' + (e.color || WHITE) + '"/></a:solidFill>');
      const fb = '<a:r>' + rpr + '<a:t>' + M().esc(M().toText(e.tex)) + '</a:t></a:r>';
      return '<mc:AlternateContent xmlns:mc="' + NS_MC + '"><mc:Choice xmlns:a14="' + NS_A14 + '" Requires="a14"><a14:m>' + inner + '</a14:m></mc:Choice><mc:Fallback>' + fb + '</mc:Fallback></mc:AlternateContent>';
    });
    zip.file(name, xml);
  }
  await cleanZip(zip, /^(ppt\/slides\/slide\d+|docProps\/[^/]+)\.xml$/);
  return zip.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' });
}

root.OfficeDoc = { buildDocx, buildPptx, buildCwPptx };
if (typeof module !== 'undefined') module.exports = root.OfficeDoc;
})(typeof window !== 'undefined' ? window : globalThis);
