import re,sys,json,base64,struct
from lxml import etree
NS={'w':'http://schemas.openxmlformats.org/wordprocessingml/2006/main','m':'http://schemas.openxmlformats.org/officeDocument/2006/math','a':'http://schemas.openxmlformats.org/drawingml/2006/main','wp':'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing','r':'http://schemas.openxmlformats.org/officeDocument/2006/relationships'}
W='{%s}'%NS['w'];M='{%s}'%NS['m']
def q(t): p,n=t.split(':'); return '{%s}%s'%(NS[p],n)

def mtext(e):
    """OMML node -> latex fragment (inside \\( \\))"""
    tag=etree.QName(e).localname
    if tag=='r':
        t=''.join(x.text or '' for x in e.findall(q('m:t')))
        nor=e.find(q('m:rPr')+'/'+q('m:nor')) is not None
        sty=e.find(q('m:rPr')+'/'+q('m:sty'))
        upright = nor or (sty is not None and sty.get(q('m:val'))=='p')
        t=t.replace(' ',' ')
        out=''
        # break into chunks
        t2=re.sub(r'([\\{}#%&_^~$])',lambda m:'\\'+m.group(1) if m.group(1) in '{}#%&_$' else m.group(1),t)
        t2=t2.replace('×',r' \times ').replace('°',r'^{\circ}').replace('Δ',r'\Delta ').replace('θ',r'\theta ').replace('λ',r'\lambda ').replace('μ',r'\mu ').replace('Ω',r'\Omega ').replace('π',r'\pi ').replace('−','-').replace('α',r'\alpha ').replace('β',r'\beta ').replace('γ',r'\gamma ').replace('ρ',r'\rho ').replace('ε',r'\varepsilon ').replace('σ',r'\sigma ').replace('φ',r'\phi ').replace('≈',r'\approx ').replace('÷',r'\div ').replace('±',r'\pm ').replace('≠',r'\neq ').replace('≤',r'\leq ').replace('≥',r'\geq ').replace('→',r'\rightarrow ')
        if not t2.strip(): return t2
        # numbers/operators regular; letters mathrm if upright else mathit
        return (r'\mathrm{%s}' if upright else r'\mathit{%s}')%t2.replace(' ',r'\ ')
    if tag in('oMath','e','num','den','sub','sup','deg','lim','fName'):
        return ''.join(mtext(c) for c in e if etree.QName(c).localname not in('rPr','ctrlPr','sSubPr','sSupPr','fPr','radPr','dPr','sPrePr','funcPr','naryPr','eqArrPr','limLowPr','limUppPr','accPr','barPr'))
    if tag=='f':
        return r'\frac{%s}{%s}'%(mtext(e.find(q('m:num'))),mtext(e.find(q('m:den'))))
    if tag=='sSup': return '{%s}^{%s}'%(mtext(e.find(q('m:e'))),mtext(e.find(q('m:sup'))))
    if tag=='sSub': return '{%s}_{%s}'%(mtext(e.find(q('m:e'))),mtext(e.find(q('m:sub'))))
    if tag=='sSubSup': return '{%s}_{%s}^{%s}'%(mtext(e.find(q('m:e'))),mtext(e.find(q('m:sub'))),mtext(e.find(q('m:sup'))))
    if tag=='sPre': return '{}_{%s}^{%s}{%s}'%(mtext(e.find(q('m:sub'))),mtext(e.find(q('m:sup'))),mtext(e.find(q('m:e'))))
    if tag=='rad':
        deg=e.find(q('m:deg')); d=mtext(deg) if deg is not None else ''
        return (r'\sqrt[%s]{%s}'%(d,mtext(e.find(q('m:e')))) if d else r'\sqrt{%s}'%mtext(e.find(q('m:e'))))
    if tag=='d':
        inner=','.join(mtext(c) for c in e.findall(q('m:e')))
        return r'\left(%s\right)'%inner
    sys.stderr.write('UNHANDLED math '+tag+'\n')
    return ''.join(mtext(c) for c in e)

def is_simple(om):
    return not any(etree.QName(x).localname in('f','sSup','sSub','sSubSup','sPre','rad','d','nary','acc','bar','func') for x in om.iter())

def plain_math(om):
    return ''.join(''.join(t.text or '' for t in r.findall(q('m:t'))) for r in om.iter(q('m:r')))

def para(p,rels,imgs,xml_dir):
    """paragraph -> text with {{img:rIdN}} markers"""
    out=''
    for ch in p:
        tag=etree.QName(ch).localname
        if tag=='r':
            for x in ch:
                xt=etree.QName(x).localname
                if xt=='t': out+=x.text or ''
                elif xt=='br': out+='\n'
                elif xt=='tab': out+=' '
                elif xt=='drawing':
                    bl=x.find('.//'+q('a:blip')); ext=x.find('.//'+q('wp:extent'))
                    rid=bl.get(q('r:embed'))
                    out+='{{img:%s:%d:%d}}'%(rels[rid],int(ext.get('cx')),int(ext.get('cy')))
        elif tag=='oMath':
            if is_simple(ch): out+=plain_math(ch)
            else:
                out+=r'\('+mtext(ch)+r'\)'
        elif tag=='oMathPara':
            for om in ch.findall(q('m:oMath')):
                out+=r'\('+mtext(om)+r'\)'
        elif tag=='hyperlink':
            out+=''.join(t.text or '' for t in ch.iter(q('w:t')))
    return out

def load(d):
    rels={}
    for m in re.finditer(r'<Relationship [^>]*Id="(rId\d+)"[^>]*Target="([^"]+)"',open(d+'/word/_rels/document.xml.rels').read()):
        rels[m.group(1)]=m.group(2)
    for m in re.finditer(r'<Relationship [^>]*Target="([^"]+)"[^>]*Id="(rId\d+)"',open(d+'/word/_rels/document.xml.rels').read()):
        rels[m.group(2)]=m.group(1)
    root=etree.parse(d+'/word/document.xml').getroot()
    body=root.find(q('w:body'))
    items=[]
    for ch in body:
        t=etree.QName(ch).localname
        if t=='p': items.append(('p',para(ch,rels,None,d)))
        elif t=='tbl':
            rows=[]
            for tr in ch.findall(q('w:tr')):
                rows.append([ '\n'.join(para(p,rels,None,d) for p in tc.findall(q('w:p'))) for tc in tr.findall(q('w:tc'))])
            items.append(('t',rows))
    return items
if __name__=='__main__':
    for k,v in load(sys.argv[1]): print(k,repr(v)[:int(sys.argv[2]) if len(sys.argv)>2 else 300])
