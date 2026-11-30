"""Theory (structured) paper docx -> bank records. Usage: build_theory.py <unzipped dir> [...]"""
import re,sys,json,base64
sys.path.insert(0,'tools')
from lxml import etree
from docx_parse import q,NS,para,load
import docx_parse as parse
W='{%s}'%NS['w']
chap=json.load(open('qb/data/chapters.json'))
cname={c['chapter_code']:c['chapter'] for c in chap}
SES={'F/M':('Feb/Mar','02'),'M/J':('May/June','05'),'O/N':('Oct/Nov','10')}
DOT=re.compile(r'\.{8,}')
def outside_math(s): return re.sub(r'\\\([\s\S]*?\\\)','',s)
def is_fill(line): return bool(DOT.search(outside_math(line)))
def clean(s):
    s=s.replace(' ',' ').replace(' ','  ')
    return re.sub(r'[ \t]+',' ',s).strip()
def nb(s): return re.sub(r'(\d) (?=(?:cm|mm|km|kg|g|m|s|N|J|W|V|A|Hz|Pa|kPa|MHz|kHz|°C|K|Ω|mA|kW|kJ|kV|dB)\b)',lambda m:m.group(1)+' ',s)
def twips(p,attr):
    sp=p.find(q('w:pPr')+'/'+q('w:spacing'))
    return int(sp.get(q('w:'+attr)) or 0) if sp is not None else 0
def walk(d):
    rels={}
    t=open(d+'/word/_rels/document.xml.rels').read()
    for m in re.finditer(r'<Relationship [^>]*Id="(rId\d+)"[^>]*Target="([^"]+)"',t): rels[m.group(1)]=m.group(2)
    for m in re.finditer(r'<Relationship [^>]*Target="([^"]+)"[^>]*Id="(rId\d+)"',t): rels[m.group(2)]=m.group(1)
    body=etree.parse(d+'/word/document.xml').getroot().find(q('w:body'))
    out=[]
    for ch in body:
        tag=etree.QName(ch).localname
        if tag=='p':
            txt=para(ch,rels,None,d)
            dotted=ch.find(q('w:pPr')+'/'+q('w:tabs')+'/'+q('w:tab')) is not None and ch.find(q('w:pPr')+'/'+q('w:tabs')+'/'+q('w:tab')).get(q('w:leader'))=='dot'
            out.append(('p',txt,dotted,twips(ch,'before'),twips(ch,'after')))
        elif tag=='tbl':
            rows=[['\n'.join(para(p,rels,None,d) for p in tc.findall(q('w:p'))) for tc in tr.findall(q('w:tc'))] for tr in ch.findall(q('w:tr'))]
            out.append(('t',rows))
    return out
LINE = 480   # twips of answer space per writing line (about 8.5 mm)
PART = re.compile(r'^\(([a-z]|[ivx]+)\)(\s|$)')
def strip_blank(ln):
    """Take the answer blank out of a question line, never the line: '(W = ............ N) [2]' -> '[2]' stays."""
    t = ln.replace('\\(', '\x01').replace('\\)', '\x02')          # protect the maths brackets
    t = re.sub(r'\s*\([^()]*\.{6,}[^()]*\)', '', t)                  # a bracket holding a blank: (density = ............ unit ............)
    return t.replace('\x01', '\\(').replace('\x02', '\\)')
def is_pure_fill(ln):
    """A line that is only an answer blank: 'distance = ............ m', 'name ............', '1 ............'."""
    t = ln.strip()
    if t.startswith('{{') or re.search(r'\[\d+\]\s*$', t): return False
    plain = outside_math(t)
    return bool(DOT.search(plain)) and len(re.sub(r'\.+', '', plain).strip()) <= 40 and not re.search(r'[A-Za-z]{3,}\s+[A-Za-z]{3,}\s+[A-Za-z]{3,}', re.sub(r'\.+', '', plain))
def dashboard_text(lay):
    """The question as shown on the Question Bank card: every line, without answer blanks or answer lines."""
    out = []
    for ln in lay:
        if ln.strip().startswith('{{ans:') or is_pure_fill(ln): continue
        out.append(strip_blank(ln))
    return '\n'.join(out)
SEP = '\x1f'
def split_blank(txt):
    """'label = ............ unit' -> (label, unit); works for plain text and for a maths phrase \\( ... \\)."""
    t = txt.strip()
    if t.startswith('\\(') and t.endswith('\\)'):
        M = t[2:-2]; m = re.search(r'\.{6,}', M)
        if not m: return t, ''
        left, right = M[:m.start()], M[m.end():]
        op = re.search(r'(\{?\\mathrm\{)$', left)
        if op:
            left = left[:op.start()]
            right = right[1:] if right.startswith('}') else op.group(1) + right
        right = re.sub(r'\\mathrm\{\.{6,}\}', '', right)
        lab = '\\(' + left + '\\)' if left.strip() else ''
        unit = '\\(' + right + '\\)' if right.strip() not in ('', '}') else ''
        return lab, unit
    parts = re.split(r'\.{6,}', t)
    return parts[0].strip(), (parts[1].strip() if len(parts) > 1 else '')
def inline_blank(ln):
    """The answer blank written inside a question line, as (label, unit), or None."""
    p = ln.replace('\\(', '\x01').replace('\\)', '\x02')
    m = re.search(r'\(([^()]*\.{6,}[^()]*)\)', p)
    return split_blank(m.group(1).replace('\x01', '\\(').replace('\x02', '\\)')) if m else None
def to_space(lay):
    """Viewer / PDF / Word text, laid out like the printed paper: the question; blank space by its marks (1 mark = 1 line, 2 = 3,
    3 = 4, then 1.5 per mark); then the answer line(s) with a dotted run, and the marks at the right end of the last one.
    A subpart without an answer blank keeps its marks at the right end of the question line. No plain writing lines."""
    out = []; st = {'mk': 0, 'idx': None, 'fills': []}
    def flush():
        mk, idx, fills = st['mk'], st['idx'], st['fills']
        if mk and idx is not None: out[idx] = re.sub(r'\s*\[\d+\]\s*$', '', out[idx])   # the marks move to the answer line, or to the end of the answer space
        if mk: out.append('{{ans:gap:%d}}' % (((3 * mk) // 2) * LINE))
        for k, (lab, unit) in enumerate(fills):
            out.append('{{ans:fill:%s}}' % SEP.join([lab, unit, str(mk) if (mk and k == len(fills) - 1) else '']))
        if mk and not fills: out.append('{{ans:mk:%d}}' % mk)   # marks where the answer space ends, at the right
        st.update(mk=0, idx=None, fills=[])
    for ln in lay:
        t = ln.strip()
        if t.startswith('{{ans:'): continue
        if PART.match(t) or t == '{{figure}}' or t.startswith('{{tbl:'): flush()
        if is_pure_fill(ln): st['fills'].append(split_blank(ln)); continue
        b = None if t.startswith('{{') else inline_blank(ln)
        if b: st['fills'].append(b); ln = strip_blank(ln)
        out.append(ln)
        m = re.search(r'\[(\d+)\]\s*$', ln) if not t.startswith('{{') else None
        if m: st['mk'] = int(m[1]); st['idx'] = len(out) - 1
    flush()
    return '\n'.join(out)
def parse_blob(blob):
    """'(a) text [1]. (b)(i) text [2]. ...' -> [[part, '[1]', text], ...]"""
    rows = []
    for ch in re.split(r'(?<=\])\.?\s+(?=\([a-z]\))', blob.strip()):
        m = re.match(r'^(\([a-z]\)(?:\([ivx]+\))?)\s+(.*?)\s*(?:\[(\d+)\])?\.?\s*$', ch, re.S)
        if m: rows.append([m[1], '[' + m[3] + ']' if m[3] else '', m[2].strip()])
        else: rows.append(['', '', ch.strip()])
    return rows
def build(dirs):
    recs=[];figs={};bad=[]
    for d in dirs:
        items=walk(d); cur=None; qs=[]; schemes={}; i=0; paper_meta=None; keyB={}
        while i<len(items):
            it=items[i]
            if it[0]=='p':
                m=re.match(r'Question (\d+) \[(.*?) \| Chapter (\d+): (.*?) \| (0625/\d+/[A-Z]/[A-Z]/\d+)\]',it[1])
                if m: cur={'qno':int(m[1]),'chnum':int(m[3]),'chname':m[4],'paper':m[5],'body':[],'dir':d}; qs.append(cur)
                elif re.match(r'Block \d+: ', it[1]): cur = None
                elif it[1].startswith('Official Marking Scheme Answer Key') and items[i+1][0]=='t' and items[i+1][1][0][0].startswith('Q#'):
                    cur=None
                    for r_ in items[i+1][1][1:]:
                        mk_=re.match(r'(0625/\d+/[A-Z]/[A-Z]/\d+) \(Q(\d+)\)', r_[1].strip())
                        if mk_: keyB[int(r_[0])]=(mk_[1], int(mk_[2]), r_[3])
                elif it[1].startswith('Official Mark Scheme'):
                    cur=None; pp=re.search(r'(0625/\d+/[A-Z]/[A-Z]/\d+)',it[1])[1]
                    for r in items[i+1][1][1:]: schemes.setdefault((pp,int(r[0])),[]).append([clean(r[1]),clean(r[2]),r[3].strip()])
                elif cur is not None: cur['body'].append(it)
                elif it[1].startswith('Series:'): paper_meta=it[1]
            else:
                if cur is not None: cur['body'].append(it)
            i+=1
        for qq in qs:
            blob=None
            if keyB:   # topic-grouped file: the heading number is only the position; the paper and its own question number are in the key
                pp_, qn_, blob = keyB[qq['qno']]
                if pp_ != qq['paper']: bad.append(('paper mismatch', qq['paper'], pp_))
                qq['qno'] = qn_
            lay=[];marks=None;imgs=[]
            for it in qq['body']:
                if it[0]=='t':
                    lay.append('{{tbl:'+'\x1e'.join('\x1f'.join(clean(c) for c in r) for r in it[1])+'}}'); continue
                _,txt,dotted,bef,aft=it
                mt=re.match(r'^\[Total:\s*(\d+)\]$',txt.strip())
                if mt: marks=int(mt[1]); continue
                parts=re.split(r'(\{\{img:[^}]*\}\})',txt)
                if any(p.startswith('{{img:') for p in parts):
                    for p in parts:
                        mm=re.match(r'\{\{img:([^:]*):(\d+):(\d+)\}\}',p)
                        if mm: imgs.append((mm[1],round(int(mm[2])/9525),round(int(mm[3])/9525))); lay.append('{{figure}}')
                        elif p.strip(): lay.append(nb(clean(p)))
                    continue
                if dotted and not txt.strip(): lay.append('{{ans:dots}}'); continue
                if not txt.strip():
                    tw=bef+aft
                    if tw>=300: lay.append('{{ans:gap:%d}}'%tw)
                    continue
                if not clean(txt): lay.append('{{ans:dots}}') if dotted else None; continue
                lay.append(nb(clean(txt)))
            qid='%s-%d'%(qq['paper'],qq['qno'])
            layout=to_space(lay)
            question=dashboard_text(lay)
            for l_ in lay:   # safety: no line of real text may be lost from the question
                if not (l_.strip().startswith('{{ans:') or is_pure_fill(l_)) and len(re.findall(r'[A-Za-z]{3,}', strip_blank(l_))) >= 3 and strip_blank(l_).strip() not in question: bad.append(('line lost from question', qid, l_[:60]))
            mm=re.match(r'0625/(\d+)/([A-Z]/[A-Z])/(\d+)',qq['paper']); sess,mon=SES[mm[2]]; yr=2000+int(mm[3])
            code='P%d'%qq['chnum']
            if cname.get(code)!=qq['chname']: bad.append(('chname',qid))
            sch=parse_blob(blob) if blob is not None else schemes.get((qq['paper'],qq['qno']))
            if not sch: bad.append(('no scheme',qid))
            if marks is None: bad.append(('no total',qid))
            if imgs:
                figs[qid]=None
                for k,(f,w,h) in enumerate(imgs):
                    png=open(qq['dir']+'/word/'+f,'rb').read()
                    b=base64.b64encode(png).decode()
                    fig={'svg':'<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="%d" height="%d" viewBox="0 0 %d %d"><image x="0" y="0" width="%d" height="%d" href="data:image/png;base64,%s"/></svg>'%(w,h,w,h,w,h,b),'w':w,'h':h}
                    figs[qid if k==0 else '%s#%d'%(qid,k+1)]=fig
            recs.append({'id':qid,'source':'PYQ','exam':'IGCSE','year':yr,'session':sess,'paper':qq['paper'],'qno':qq['qno'],'type':'Subjective','class':'IGCSE','chapter_code':code,'chapter':cname.get(code,qq['chname']),'difficulty':'','question':question,'layout':layout,'marks':marks,'scheme':sch or [],'options':[],'answer':'','topic_code':'','topic':'','sort_date':'%d-%s-01'%(yr,mon)})
    return recs,figs,bad
if __name__=='__main__':
    recs,figs,bad=build(sys.argv[1:])
    print(len(recs),len(figs),bad)
    json.dump(recs,open('recsT.json','w'),ensure_ascii=False,indent=1);json.dump(figs,open('figsT.json','w'),ensure_ascii=False)
