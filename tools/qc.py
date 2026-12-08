#!/usr/bin/env python3
"""Across the Aisle world QC. Usage: python3 qc.py path/to/index.html [report.md]
Audits OKD data: building placement, road overlap, overlaps, bounds, dimensions, road connectivity, key destinations."""
import json,sys,math,collections
from shapely.geometry import Polygon,LineString,Point
from shapely.strtree import STRtree
src=sys.argv[1];out=sys.argv[2] if len(sys.argv)>2 else 'qc_report.md'
import subprocess,re
s=open(src).read();i=s.index('const OKD=');j=s.index('})();',i)+5
open('/tmp/_okd.js','w').write(s[i:j]+';console.log(JSON.stringify(OKD));')
O=json.loads(subprocess.check_output(['node','/tmp/_okd.js'],text=True))
B=O['b'];R=O['r']
rep=[];C=collections.Counter()
def add(k,msg):C[k]+=1;rep.append((k,msg))
polys=[]
for n,b in enumerate(B):
    p=b['p']
    if len(p)<6:add('bad_polygon','#%d %s: <3 points'%(n,b.get('n')));polys.append(None);continue
    pg=Polygon(list(zip(p[0::2],p[1::2])))
    if not pg.is_valid:pg=pg.buffer(0)
    polys.append(pg)
    a=pg.area;w=pg.bounds
    ext=max(w[2]-w[0],w[3]-w[1])
    if a<6:add('tiny','#%d %s area %.1f m2'%(n,b.get('n') or '',a))
    if ext>650:add('huge','#%d %s extent %.0f m'%(n,b.get('n') or '',ext))
    h=b.get('h',0)
    if h and h>260:add('implausible_height','#%d %s h=%s'%(n,b.get('n'),h))
    if abs(w[0])>4000 or abs(w[1])>5000 or abs(w[2])>4000 or abs(w[3])>5000:add('outside_bounds','#%d %s'%(n,b.get('n') or ''))
vp=[(i,p) for i,p in enumerate(polys) if p is not None and not p.is_empty]
tree=STRtree([p for _,p in vp])
# building vs building
seen=set()
for k,(i,p) in enumerate(vp):
    for j in tree.query(p):
        i2=vp[j][0]
        if i2<=i or (i,i2) in seen:continue
        q=vp[j][1]
        try:inter=p.intersection(q).area
        except Exception:continue
        m=min(p.area,q.area)
        if m>0 and inter/m>.35:
            seen.add((i,i2));add('building_overlap','#%d %s <> #%d %s (%.0f%% of smaller)'%(i,B[i].get('n') or '',i2,B[i2].get('n') or '',100*inter/m))
# road corridors (driveable only)
DR=('motorway','motorway_link','primary','secondary','tertiary','residential','unclassified')
rl=[];rm=[]
for r in R:
    if r['c'] not in DR or len(r['p'])<4 or r.get('br'):continue
    ln=LineString(list(zip(r['p'][0::2],r['p'][1::2])))
    rl.append(ln.buffer(max(3,(r.get('w') or 8)/2)));rm.append(r)
rt=STRtree(rl)
for i,p in vp:
    b=B[i]
    if b.get('h',0)==0 and b.get('e')==1:continue  # footprints flagged as flat extras
    for j in rt.query(p):
        inter=p.intersection(rl[j]).area
        if p.area>0 and inter/p.area>.25:
            add('building_in_road','#%d %s on %s %s (%.0f%%)'%(i,b.get('n') or '',rm[j]['c'],rm[j].get('n') or '',100*inter/p.area));break
# connectivity
par={}
def f(a):
    while par.setdefault(a,a)!=a:
        par[a]=par[par[a]];a=par[a]
    return a
key=lambda x,z:(round(x/4),round(z/4))
for r in R:
    if r['c'] in('footway','cycleway','path','pedestrian','steps'):continue
    p=r['p'];pts=[key(p[k],p[k+1]) for k in range(0,len(p),2)]
    for a,b in zip(pts,pts[1:]):par[f(a)]=f(b)
comps=collections.Counter(f(key(r['p'][0],r['p'][1])) for r in R if r['c'] not in('footway','cycleway','path','pedestrian','steps'))
main=comps.most_common(1)[0][0]
def road_near(x,z):
    best=None;bd=1e18
    for r in R:
        if r['c'] in('footway','cycleway','path','pedestrian','steps'):continue
        p=r['p']
        for k in range(0,len(p),2):
            d=math.hypot(p[k]-x,p[k+1]-z)
            if d<bd:bd=d;best=r
    return best,bd
for r in R:
    if r['c'] in('motorway','motorway_link','primary','secondary') and f(key(r['p'][0],r['p'][1]))!=main and len(r['p'])>=6:
        add('disconnected_major_road','%s %s (%d pts) not connected to main network'%(r['c'],r.get('n') or '',len(r['p'])//2))
dests={'Capitol':(1194,-2380),'City Hall':(-384,114),'Devon':(-95,350),'Union Station':(-194,1394),'Santa Fe Depot':(334,543),'OU Medical':(1900,-1060),'History Center':(1499,-2662)}
dres={}
for n,(x,z) in dests.items():
    r,d=road_near(x,z);ok=f(key(r['p'][0],r['p'][1]))==main;dres[n]=(round(d),ok)
    if d>120:add('destination_far_from_road','%s is %.0f m from nearest road'%(n,d))
    if not ok:add('destination_disconnected',n)
# motorway ramp dead ends
ends=collections.Counter()
for r in R:
    if r['c'] in('motorway','motorway_link'):
        p=r['p'];ends[key(p[0],p[1])]+=1;ends[key(p[-2],p[-1])]+=1
dead=[k for k,v in ends.items() if v==1]
add_n=0
for r in R:
    if r['c']=='motorway_link':
        p=r['p'];a=key(p[0],p[1]);b=key(p[-2],p[-1])
        if ends[a]==1 and ends[b]==1:
            # check join to any road
            x,z=p[0],p[1];rr,d=road_near(x,z)
            if d>25:add('ramp_floating_end','ramp %s starts %.0f m from any road'%(r.get('n') or '',d))
tot=len(B)
lines=['# World QC report','','Source: %s'%src,'','Buildings inspected: %d'%tot,'Road segments inspected: %d'%len(R),'Total issues: %d'%sum(C.values()),'','## Issue counts','']+['- %s: %d'%(k,v) for k,v in C.most_common()]+['','## Destination reachability (m to nearest road, connected to main network)','']+['- %s: %s m, %s'%(k,v[0],'connected' if v[1] else 'DISCONNECTED') for k,v in dres.items()]+['','## First 40 issues per type','']
shown=collections.Counter()
for k,m in rep:
    if shown[k]<40:lines.append('- [%s] %s'%(k,m));shown[k]+=1
open(out,'w').write('\n'.join(lines))
print('\n'.join(lines[:30]))
