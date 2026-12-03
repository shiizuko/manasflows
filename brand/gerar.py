import math, random, sys
OUT=sys.argv[1]; random.seed(11)
def star4(x,y,r,fill,stroke,sw=1.2,rot=0):
    pts=[]
    for i in range(8):
        a=math.radians(rot-90+i*45); rr=r if i%2==0 else r*0.28
        pts.append((x+rr*math.cos(a), y+rr*math.sin(a)))
    d="M"+" L".join(f"{px:.1f},{py:.1f}" for px,py in pts)+"Z"
    return f'<path d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" stroke-linejoin="round"/>'
def star5(x,y,r,fill,stroke,sw=1.0,rot=0):
    pts=[]
    for i in range(10):
        a=math.radians(rot-90+i*36); rr=r if i%2==0 else r*0.48
        pts.append((x+rr*math.cos(a), y+rr*math.sin(a)))
    return '<path d="M'+" L".join(f"{px:.1f},{py:.1f}" for px,py in pts)+f'Z" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" stroke-linejoin="round"/>'
CX,CY=80,118
# uneven burst: long spikes and short ones, never regular
spikes=[(0,58),(24,34),(47,72),(70,30),(96,52),(118,36),(141,80),(166,31),(190,62),(214,36),(238,86),(262,33),(286,66),(311,38),(334,44)]
pts=[]
for i,(ang,r) in enumerate(spikes):
    a=math.radians(ang-90+random.uniform(-4,4)); pts.append((CX+r*math.cos(a),CY+r*math.sin(a)))
    nxt=spikes[(i+1)%len(spikes)][0] if i+1<len(spikes) else 360
    mid=math.radians((ang+nxt)/2-90); ri=random.uniform(17,23)
    pts.append((CX+ri*math.cos(mid),CY+ri*math.sin(mid)))
burst="M"+" L".join(f"{x:.1f},{y:.1f}" for x,y in pts)+"Z"
DEFS='''<radialGradient id="ice" cx="0.5" cy="0.5" r="0.62"><stop offset="0" stop-color="#FFFFFF"/><stop offset="0.42" stop-color="#F6F9FF"/><stop offset="0.62" stop-color="#D3E2FA"/><stop offset="0.85" stop-color="#86A9E8"/><stop offset="1" stop-color="#2F5FC4"/></radialGradient>
<linearGradient id="iri" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#C9B8F2"/><stop offset="0.5" stop-color="#F7EDB0"/><stop offset="1" stop-color="#A9D2F5"/></linearGradient>
<filter id="pencil" x="-15%" y="-15%" width="130%" height="130%"><feTurbulence type="fractalNoise" baseFrequency="0.05" numOctaves="2" seed="3"/><feDisplacementMap in="SourceGraphic" scale="2.4" result="d"/><feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="1" seed="9" result="n"/><feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 -0.45 1.05" result="nm"/><feComposite in="d" in2="nm" operator="in"/></filter>
<filter id="soft"><feGaussianBlur stdDeviation="1.4"/></filter>'''
def mark(trail=True):
    b=f'<g transform="translate(12,20) scale(0.82)"><path d="{burst}" fill="#F4F8FF" transform="translate({CX},{CY}) scale(0.8) translate({-CX},{-CY})"/><g filter="url(#pencil)">'
    b+=f'<path d="{burst}" fill="none" stroke="#2F5FC4" stroke-width="6" stroke-linejoin="round" filter="url(#soft)" opacity="0.9"/>'
    b+=f'<path d="{burst}" fill="url(#ice)" stroke="#2F5FC4" stroke-width="2" stroke-linejoin="round"/>'
    b+=star4(CX+14,CY-26,13,"#F6E7A6","#7F9BD8",1.1)+star4(CX-12,CY+30,10,"#F6E7A6","#7F9BD8",1.0)+star4(CX+30,CY+6,8,"#9CC0F2","#4A78CF",1.0)
    b+=f'<circle cx="{CX+4}" cy="{CY+4}" r="1.6" fill="#4A78CF"/>'
    if trail:
        # the trail flows up and out of the burst
        for i in range(9):
            t=i/8; x=CX+36+t*80; y=CY-38-t*80+math.sin(t*5)*6
            r=8.5-5.5*t
            col=["#A9C6F2","#F7EDB0","#C9B8F2","#9CC0F2","#F7EDB0"][i%5]
            b+=star5(x,y,r,col,"#4A78CF",0.9,rot=random.uniform(-25,25))
            if i<8: b+=f'<circle cx="{x+6:.1f}" cy="{y+5:.1f}" r="{max(0.8,2.2-1.6*t):.1f}" fill="#7F9BD8" opacity="0.7"/>'
        b+=star4(CX+66,CY-22,7,"#B9D3F5","#4A78CF",1.0)
    return b+'</g></g>'
def doc(bg,body,rx=0): return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><defs>{DEFS}</defs>'+(f'<rect width="200" height="200" rx="{rx}" fill="{bg}"/>' if bg else "")+body+'</svg>'
open(f"{OUT}/estrela.svg","w").write(doc(None,mark()))
open(f"{OUT}/estrela-papel.svg","w").write(doc("#F6F3EE",mark(),36))
open(f"{OUT}/estrela-noite.svg","w").write(doc("#16163A",mark(),36))
# small: burst alone, recentred
small=mark(False).replace('translate(12,20) scale(0.82)','translate(8,-36) scale(1.15)',1)
open(f"{OUT}/sinal.svg","w").write(doc("#F6F3EE",small,40))
open(f"{OUT}/sinal-noite.svg","w").write(doc("#16163A",small,40))

open(f"{OUT}/sinal-transparente.svg","w").write(doc(None,small))
open(f"{OUT}/logo-noite-transparente.svg","w").write(doc(None,mark()))
