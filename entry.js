import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { TilesRenderer, WGS84_ELLIPSOID } from '3d-tiles-renderer';
import { GoogleCloudAuthPlugin } from '3d-tiles-renderer/core/plugins';
import { GLTFExtensionsPlugin, TilesFadePlugin, UpdateOnChangePlugin } from '3d-tiles-renderer/plugins';

const $ = s => document.querySelector(s);
const qs = new URLSearchParams(location.search);
const MOCK = qs.has('mock');
let KEY = qs.get('key') || (()=>{try{return localStorage.getItem('gkey')||''}catch(e){return ''}})() || (window.__GKEY||'');
const SPOTS = {
  '1': {n:'Downtown',            lat:35.46640, lon:-97.51080, h:0.6},
  '2': {n:'Bricktown',          lat:35.46540, lon:-97.50780, h:1.2},
  '3': {n:'Automobile Alley',   lat:35.47720, lon:-97.51880, h:1.5},
  '4': {n:'Skydance Bridge',    lat:35.46110, lon:-97.51960, h:2.4},
  '5': {n:'Scissortail Park',   lat:35.46010, lon:-97.51420, h:0.0}
};
const ORIGIN = {lat:35.46745, lon:-97.51470};
/* ---------- road network (from the game's OSM data), world metres: x east, z south ---------- */
const CELL=60, grid=new Map(); let roadsReady=false;
let ROADS=[];
const roadsP=fetch('roads2.json').then(r=>r.json()).then(rs=>{
  ROADS=rs; for(let ri=0;ri<rs.length;ri++){const r=rs[ri];const p=r.p;for(let i=0;i+3<p.length;i+=2){const seg=[p[i],p[i+1],p[i+2],p[i+3],r.c,ri];
    const x0=Math.floor(Math.min(seg[0],seg[2])/CELL),x1=Math.floor(Math.max(seg[0],seg[2])/CELL),z0=Math.floor(Math.min(seg[1],seg[3])/CELL),z1=Math.floor(Math.max(seg[1],seg[3])/CELL);
    for(let cx=x0;cx<=x1;cx++)for(let cz=z0;cz<=z1;cz++){const k=cx+','+cz;let a=grid.get(k);if(!a){a=[];grid.set(k,a);}a.push(seg);}}}
  try{buildGraph();}catch(e){console.warn('graph',e);} roadsReady=true;}).catch(()=>{});
function nearestRoad(x,z,maxD){ let best=null,bd=maxD*maxD; const rc=Math.ceil(maxD/CELL), cx=Math.floor(x/CELL), cz=Math.floor(z/CELL);
  for(let i=-rc;i<=rc;i++)for(let j=-rc;j<=rc;j++){const a=grid.get((cx+i)+','+(cz+j)); if(!a)continue;
    for(const s of a){const dx=s[2]-s[0],dz=s[3]-s[1],L=dx*dx+dz*dz||1e-9;let t=((x-s[0])*dx+(z-s[1])*dz)/L;t=Math.max(0,Math.min(1,t));const px=s[0]+dx*t,pz=s[1]+dz*t,d=(x-px)**2+(z-pz)**2;
      if(d<bd){bd=d;const l=Math.sqrt(L);best={x:px,z:pz,dx:dx/l,dz:dz/l,d:Math.sqrt(d),c:s[4],ri:s[5]};}}}
  return best; }


/* ---------- renderer / scene ---------- */
const renderer = new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
renderer.setPixelRatio(Math.min(devicePixelRatio,2));
renderer.setSize(innerWidth,innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene();
const SKY = new THREE.Color(0xa8c6e8);
{const c=document.createElement('canvas');c.width=4;c.height=256;const x=c.getContext('2d'),g=x.createLinearGradient(0,0,0,256);g.addColorStop(0,'#4f86d6');g.addColorStop(.45,'#9cc2ec');g.addColorStop(.52,'#dce9f5');g.addColorStop(1,'#dce9f5');x.fillStyle=g;x.fillRect(0,0,4,256);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.mapping=THREE.EquirectangularReflectionMapping;scene.background=t;}
SKY.set(0xd5e4f3); scene.fog = new THREE.Fog(SKY, 500, 3200);
renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.05;
{const v=document.createElement('div');v.style.cssText='position:fixed;inset:0;pointer-events:none;z-index:3;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(8,14,28,.38) 100%)';document.body.appendChild(v);}
const camera = new THREE.PerspectiveCamera(62, innerWidth/innerHeight, 0.5, 12000);
scene.add(new THREE.HemisphereLight(0xffffff, 0xb9b6ad, 2.1));
const sun = new THREE.DirectionalLight(0xfff1d6, 1.6); sun.position.set(-300,500,200); scene.add(sun);
addEventListener('resize',()=>{renderer.setSize(innerWidth,innerHeight);camera.aspect=innerWidth/innerHeight;camera.updateProjectionMatrix();});

/* ---------- world: Google photorealistic tiles (or mock ground) ---------- */
let cutUref=null; let tiles=null, groundMeshes=[], mockGroundY=360;
const frame = new THREE.Matrix4(), toYUp = new THREE.Matrix4().makeRotationX(-Math.PI/2);
const err = m => { const e=$('#err'); e.textContent=m; e.style.display=m?'block':'none'; };
function worldFromLatLon(lat,lon,h){ // metres east/up/south relative to origin frame
  const p=new THREE.Vector3(); WGS84_ELLIPSOID.getCartographicToPosition(lat*Math.PI/180,lon*Math.PI/180,h||0,p);
  p.applyMatrix4(tiles.group.matrix); return p;
}

/* ---------- ground flattening: remove cars/trees/buildings/blobs from the photo mesh, keep only the ground ---------- */
const FTOP=new Map(), FBASE=new Map(); let FPREP=false; const _fM=new THREE.Matrix4(), _fI=new THREE.Matrix4(), _fv=new THREE.Vector3();
function prepFP(){ if(FPREP||!BLD.length)return; FPREP=true; BLD.forEach((b,i)=>{ b.id=i; let P=b.p.slice(); if(Math.abs(P[0]-P[P.length-2])<.05&&Math.abs(P[1]-P[P.length-1])<.05)P.length-=2; if(P.length<6){b.O=null;return;} b.O=polyOutset(P,1.5); b.O9=polyOutset(P,.9); let a=1e9,c=1e9,d=-1e9,e=-1e9; for(let k=0;k<b.O.length;k+=2){a=Math.min(a,b.O[k]);d=Math.max(d,b.O[k]);c=Math.min(c,b.O[k+1]);e=Math.max(e,b.O[k+1]);} b.bb=[a,c,d,e]; }); }
function inPoly(O,x,z){ let c=false; for(let i=0,j=O.length-2;i<O.length;j=i,i+=2){ const xi=O[i],zi=O[i+1],xj=O[j],zj=O[j+1]; if((zi>z)!==(zj>z)&&x<(xj-xi)*(z-zi)/(zj-zi)+xi)c=!c; } return c; }
function fpAt(x,z){ const cx=Math.floor(x/BC), cz=Math.floor(z/BC); for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){ const l=bcell.get((cx+i)+','+(cz+j)); if(!l)continue; for(const b of l){ if(!b.O)continue; const q=b.bb; if(x<q[0]||x>q[2]||z<q[1]||z>q[3])continue; if(inPoly(b.O,x,z))return b; } } return null; }
function bldHit(x,z){ if(!FPREP)return false; const cx=Math.floor(x/BC), cz=Math.floor(z/BC); for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){ const l=bcell.get((cx+i)+','+(cz+j)); if(!l)continue; for(const b of l){ if(!b.O9)continue; const q=b.bb; if(x<q[0]||x>q[2]||z<q[1]||z>q[3])continue; if(inPoly(b.O9,x,z))return true; } } return false; }
function carHit(x,z,yaw){ const fx=Math.sin(yaw),fz=-Math.cos(yaw),rx=-fz,rz=fx; const L=2.3,Wd=1.0; return bldHit(x+fx*L,z+fz*L)||bldHit(x-fx*L,z-fz*L)||bldHit(x+rx*Wd,z+rz*Wd)||bldHit(x-rx*Wd,z-rz*Wd)||bldHit(x,z)||bldHit(x+fx*L+rx*Wd,z+fz*L+rz*Wd)||bldHit(x+fx*L-rx*Wd,z+fz*L-rz*Wd); }
function nearBridge(x,z){ const a=grid.get(Math.floor(x/CELL)+','+Math.floor(z/CELL)); if(!a)return false; for(const sg of a){ const r=ROADS[sg[5]]; if(!r.br)continue; const dx=sg[2]-sg[0],dz=sg[3]-sg[1]; const L=dx*dx+dz*dz+1e-4; let t=((x-sg[0])*dx+(z-sg[1])*dz)/L; t=Math.max(0,Math.min(1,t)); const d=Math.hypot(x-sg[0]-dx*t,z-sg[1]-dz*t); if(d<(r.w||10)/2+16)return true; } return false; }
const pendingTiles=[];
function flattenTile(sc){ if(!roadsReady||!BLD.length){ pendingTiles.push(sc); return; } prepFP(); sc.updateMatrixWorld(true);
  const root=tiles.group; root.updateMatrixWorld(true); const pre=sc.parent?null:root.matrixWorld;
  sc.traverse(o=>{ if(!o.isMesh||!o.geometry||o.geometry.__flat)return; const geo=o.geometry; let pa=geo.attributes.position; if(!pa)return; geo.__flat=true;
    _fM.copy(o.matrixWorld); if(pre)_fM.premultiply(pre); _fI.copy(_fM).invert(); const n=pa.count;
    const W=new Float32Array(n*3); let mnx=1e9,mxx=-1e9,mnz=1e9,mxz=-1e9;
    for(let i=0;i<n;i++){ _fv.set(pa.getX(i),pa.getY(i),pa.getZ(i)).applyMatrix4(_fM); W[i*3]=_fv.x;W[i*3+1]=_fv.y;W[i*3+2]=_fv.z; if(_fv.x<mnx)mnx=_fv.x; if(_fv.x>mxx)mxx=_fv.x; if(_fv.z<mnz)mnz=_fv.z; if(_fv.z>mxz)mxz=_fv.z; }
    if(mxx-mnx>6000||mxz-mnz>6000)return;
    const CS=5, gw=Math.ceil((mxx-mnx)/CS)+3, gh=Math.ceil((mxz-mnz)/CS)+3; const g1=new Float32Array(gw*gh).fill(1e9), g2=new Float32Array(gw*gh).fill(1e9);
    for(let i=0;i<n;i++){ const ix=((W[i*3]-mnx)/CS|0)+1, iz=((W[i*3+2]-mnz)/CS|0)+1, k=iz*gw+ix; if(W[i*3+1]<g1[k])g1[k]=W[i*3+1]; }
    for(let z=1;z<gh-1;z++)for(let x=1;x<gw-1;x++){ let m=1e9; for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){ const v=g1[(z+dz)*gw+x+dx]; if(v<m)m=v; } g2[z*gw+x]=m; }
    const fid=new Int32Array(n).fill(-1);
    for(let i=0;i<n;i++){ const b=fpAt(W[i*3],W[i*3+2]); if(!b)continue; fid[i]=b.id; const y=W[i*3+1]; const t=FTOP.get(b.id); if(t===undefined||y>t)FTOP.set(b.id,y); const bs=FBASE.get(b.id); if(bs===undefined||y<bs)FBASE.set(b.id,y); }
    if(!(pa.array instanceof Float32Array)||pa.isInterleavedBufferAttribute){ const na=new Float32Array(n*3); for(let i=0;i<n;i++){na[i*3]=pa.getX(i);na[i*3+1]=pa.getY(i);na[i*3+2]=pa.getZ(i);} pa=new THREE.BufferAttribute(na,3); geo.setAttribute('position',pa); }
    const fl=new Float32Array(n); const bd=new Float32Array(n); let any=false, anyB=false;
    for(let i=0;i<n;i++){ const x=W[i*3],y=W[i*3+1],z=W[i*3+2]; const k=(((z-mnz)/CS|0)+1)*gw+((x-mnx)/CS|0)+1; let tg=g2[k]; if(!(tg<1e8))tg=y; if(fid[i]>=0){ const bs=FBASE.get(fid[i]); if(bs<tg)tg=bs; }
      if(fid[i]>=0){ bd[i]=1; anyB=true; continue; } if(y-tg>0.45){ if(nearBridge(x,z))continue; _fv.set(x,tg,z).applyMatrix4(_fI); pa.setXYZ(i,_fv.x,_fv.y,_fv.z); if(y-tg>0.7)fl[i]=1; any=true; } }
    if(anyB)geo.setAttribute('aBd',new THREE.BufferAttribute(bd,1)); if(any||anyB){ if(any)geo.setAttribute('aFl',new THREE.BufferAttribute(fl,1)); pa.needsUpdate=true; geo.computeBoundingSphere(); geo.computeBoundingBox(); } }); }
setInterval(()=>{ if(roadsReady&&BLD.length&&pendingTiles.length&&tiles){ const k=pendingTiles.splice(0,6); k.forEach(sc=>{ try{flattenTile(sc);}catch(e){} }); } },200);

/* small floating meshes (shards, flying cars/trees): flatten to the lowest ground under them */
function sweepSmall(){ if(!tiles||!S.ready||!roadsReady)return; let budget=8; const now=performance.now(); const px=S.pos.x,pz=S.pos.z;
  tiles.group.traverseVisible(o=>{ if(budget<=0||!o.isMesh||!o.geometry||!o.geometry.attributes.position)return; if((o.__swn||0)>=3||now-(o.__swt||0)<5000)return;
    const geo=o.geometry; if(!geo.boundingSphere)geo.computeBoundingSphere(); const bs=geo.boundingSphere; _fv.copy(bs.center).applyMatrix4(o.matrixWorld); if(Math.abs(_fv.x-px)+Math.abs(_fv.z-pz)>520)return; budget--; o.__swt=now;
    const pa=geo.attributes.position; const n=pa.count; o.updateWorldMatrix(true,false); const M=o.matrixWorld, I=_fI.copy(M).invert(); let mnx=1e9,mxx=-1e9,mnz=1e9,mxz=-1e9,mny=1e9; const W=new Float32Array(n*3);
    for(let i=0;i<n;i++){ _fv.set(pa.getX(i),pa.getY(i),pa.getZ(i)).applyMatrix4(M); W[i*3]=_fv.x;W[i*3+1]=_fv.y;W[i*3+2]=_fv.z; if(_fv.x<mnx)mnx=_fv.x; if(_fv.x>mxx)mxx=_fv.x; if(_fv.z<mnz)mnz=_fv.z; if(_fv.z>mxz)mxz=_fv.z; if(_fv.y<mny)mny=_fv.y; }
    if(mxx-mnx>90||mxz-mnz>90){ o.__swn=9; return; }
    const hit=lowestGround((mnx+mxx)/2,(mnz+mxz)/2); if(!hit)return; o.__swn=(o.__swn||0)+1; const gy=hit.point.y; if(mny<gy-3)return;
    let fl=geo.attributes.aFl; let any=false; for(let i=0;i<n;i++){ const x=W[i*3],y=W[i*3+1],z=W[i*3+2]; if(y-gy>2.2&&!nearBridge(x,z)){ _fv.set(x,gy,z).applyMatrix4(I); pa.setXYZ(i,_fv.x,_fv.y,_fv.z); if(!fl){ fl=new THREE.BufferAttribute(new Float32Array(n),1); geo.setAttribute('aFl',fl);} fl.array[i]=1; any=true; } }
    if(any){ pa.needsUpdate=true; fl.needsUpdate=true; geo.computeBoundingSphere(); geo.computeBoundingBox(); } }); }
setInterval(()=>{ try{sweepSmall();}catch(e){} },300);
function setupTiles(){
  tiles = new TilesRenderer();
  tiles.registerPlugin(new GoogleCloudAuthPlugin({apiToken:KEY,autoRefreshToken:true}));
  const draco = new DRACOLoader().setDecoderPath('https://www.gstatic.com/draco/v1/decoders/');
  tiles.registerPlugin(new GLTFExtensionsPlugin({dracoLoader:draco}));
  tiles.registerPlugin(new TilesFadePlugin());
  tiles.errorTarget = 4; tiles.lruCache.maxBytesSize = 1.2*1024**3; tiles.lruCache.minSize=400;
  const sched=f=>{let d=false;requestAnimationFrame(()=>{if(!d){d=true;f();}});setTimeout(()=>{if(!d){d=true;f();}},50);};
  [tiles.downloadQueue,tiles.parseQueue,tiles.processNodeQueue].forEach(q=>{if(q)q.schedulingCallback=sched;});
  tiles.setCamera(camera); tiles.setResolutionFromRenderer(camera,renderer);
  // ENU frame at origin -> three Y-up world
  WGS84_ELLIPSOID.getEastNorthUpFrame(ORIGIN.lat*Math.PI/180,ORIGIN.lon*Math.PI/180,0,frame);
  tiles.group.matrixAutoUpdate=false; tiles.group.matrix.copy(toYUp).multiply(frame.clone().invert());
  tiles.group.matrixWorldNeedsUpdate=true;
  const NSEG=24, cutU={uBox:{value:new THREE.Vector4(1e9,1e9,-1e9,-1e9)},uSeg:{value:Array.from({length:NSEG},()=>new THREE.Vector4())},uSegY:{value:Array.from({length:NSEG},()=>new THREE.Vector2())},uHW:{value:new Float32Array(NSEG)},uN:{value:0},uPXZ:{value:new THREE.Vector2()},uPY:{value:0},uFac:{value:1}};
  cutUref=cutU; window.__cutU=cutU; const patchMat=m=>{ if(m.__cut)return; m.__cut=true; m.toneMapped=false; const prev=m.onBeforeCompile; const pk=m.customProgramCacheKey?m.customProgramCacheKey.bind(m):()=>'';
    m.onBeforeCompile=(sh,r)=>{ if(prev)prev.call(m,sh,r); const MR=/void\s+main\s*\(\s*\)\s*\{/; if(!MR.test(sh.vertexShader)||!MR.test(sh.fragmentShader)||sh.fragmentShader.indexOf('#include <map_fragment>')<0||sh.vertexShader.indexOf('#include <project_vertex>')<0)return; Object.assign(sh.uniforms,cutU);
      sh.vertexShader=sh.vertexShader.replace(MR,'varying vec3 vWPc; attribute float aFl; varying float vFl; attribute float aBd; varying float vB;\nvoid main() { vFl=aFl; vB=aBd;').replace('#include <project_vertex>','#include <project_vertex>\n vWPc=(modelMatrix*vec4(transformed,1.0)).xyz;');
      sh.fragmentShader=sh.fragmentShader.replace(MR,'varying vec3 vWPc; varying float vFl; varying float vB; uniform vec4 uBox; uniform vec4 uSeg[24]; uniform vec2 uSegY[24]; uniform float uHW[24]; uniform int uN; uniform vec2 uPXZ; uniform float uPY; uniform float uFac;\nvoid main() {\n float bandY=-1e5; float rdMin=1e5; for(int i=0;i<24;i++){ if(i>=uN)break; vec4 sg=uSeg[i]; vec2 d=sg.zw-sg.xy; float L=dot(d,d)+1e-4; vec2 pp=vWPc.xz-sg.xy; float t=clamp(dot(pp,d)/L,0.0,1.0); float dist=length(pp-d*t); float ry=mix(uSegY[i].x,uSegY[i].y,t); rdMin=min(rdMin,dist-uHW[i]+2.0); if(dist<uHW[i]){ if(vWPc.y>ry+0.85&&vWPc.y<ry+4.3) discard; if(dist<uHW[i]-2.1&&vWPc.y<ry+0.6&&vWPc.y>ry-4.0) discard; } if(dist<uHW[i]+22.0) bandY=ry; }\n')
        .replace('#include <map_fragment>','#include <map_fragment>\n if(vB>0.5&&vWPc.x>uBox.x&&vWPc.x<uBox.z&&vWPc.z>uBox.y&&vWPc.z<uBox.w) discard;\n { float lq=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722)); if(vB<0.5&&rdMin>2.5&&lq>0.55&&diffuseColor.b>=diffuseColor.r-0.01&&diffuseColor.b>=diffuseColor.g-0.02){ float rip=.5+.5*sin(vWPc.x*.9+vWPc.z*.6); diffuseColor.rgb=mix(vec3(.50,.48,.45),vec3(.56,.54,.50),rip*.5); } }\n if(vFl>0.02){ float fl=smoothstep(.3,.7,vFl); float hh=fract(sin(dot(floor(vWPc.xz*0.8),vec2(12.9898,78.233)))*43758.5453); vec3 asph=vec3(.30,.31,.33)+hh*.035; vec3 conc=vec3(.47,.45,.41)+hh*.04; diffuseColor.rgb=mix(diffuseColor.rgb,mix(conc,asph,step(rdMin,2.5)),fl); }\n if(vB<0.5&&rdMin>5.0&&abs(vWPc.x-uPXZ.x)+abs(vWPc.z-uPXZ.y)<240.){ vec3 c0=diffuseColor.rgb; float l0=dot(c0,vec3(.2126,.7152,.0722)); float h2=fract(sin(dot(floor(vWPc.xz*0.6),vec2(12.9898,78.233)))*43758.5453); vec3 tg; if(l0<.2) tg=vec3(.29,.30,.32); else if(c0.g>c0.r*1.03&&c0.g>c0.b*1.04) tg=vec3(.33,.45,.20)*(.92+.16*h2); else if(c0.r>c0.g*1.12&&c0.r>c0.b*1.3) tg=vec3(.60,.33,.21)*(.92+.14*h2); else tg=vec3(.52,.50,.47)*(.93+.12*h2); diffuseColor.rgb=mix(c0,tg,.88); }\n if(vB<0.5&&uFac>0.5&&abs(vWPc.x-uPXZ.x)+abs(vWPc.z-uPXZ.y)<900.&&vWPc.y>uPY+8.0+0.02*(abs(vWPc.x-uPXZ.x)+abs(vWPc.z-uPXZ.y))) discard;\n if(vB<0.5&&uFac>0.5&&abs(vWPc.x)<1600.&&abs(vWPc.z)<1700.){ vec3 fn=normalize(cross(dFdx(vWPc),dFdy(vWPc))); if(abs(fn.y)<0.72&&!(bandY>-1e4&&vWPc.y<bandY+0.5)) discard; }\n if(bandY>-1e4&&vWPc.y>bandY+1.5&&vWPc.y<bandY+40.0){ vec3 cc=diffuseColor.rgb; if(cc.g>cc.r*1.05&&cc.g>cc.b*1.08&&(cc.g-min(cc.r,cc.b))>0.02) discard; }\n { float lu=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722)); vec3 c=mix(vec3(lu),diffuseColor.rgb,1.13); c=(c-.17)*1.07+.17; float ao=.80+.20*smoothstep(0.,7.,vWPc.y-uPY); float nearP=step(abs(vWPc.x-uPXZ.x)+abs(vWPc.z-uPXZ.y),450.); diffuseColor.rgb=c*mix(1.0,ao,nearP); }'); };
    m.customProgramCacheKey=()=>pk()+'cut19'; m.needsUpdate=true; };
  tiles.addEventListener('load-model',({scene:s})=>{ try{ flattenTile(s); }catch(e){ console.warn('flatten',e); } s.traverse(o=>{ if(o.material){ patchMat(o.material); if(o.material.map){o.material.map.anisotropy=8;}  } }); });
  tiles.addEventListener('load-error',e=>{ console.warn('tile error',e); const msg=String((e.error&&e.error.message)||e.error||''); if(/40[13]/.test(msg)) err('Google refused the key (403). Check that Map Tiles API is enabled and the website restriction matches this address.'); });
  scene.add(tiles.group);
}
function setupMock(){
  const g=new THREE.Mesh(new THREE.PlaneGeometry(6000,6000),new THREE.MeshStandardMaterial({color:0x6b7076,roughness:1}));
  g.rotation.x=-Math.PI/2; g.position.y=mockGroundY; scene.add(g); groundMeshes=[g];
  const m=new THREE.MeshStandardMaterial({color:0xc9b79c});
  for(let i=0;i<60;i++){const b=new THREE.Mesh(new THREE.BoxGeometry(30+Math.random()*40,40+Math.random()*180,30+Math.random()*40),m);b.position.set((Math.random()-.5)*900,mockGroundY+b.geometry.parameters.height/2,(Math.random()-.5)*900);if(Math.hypot(b.position.x,b.position.z)<60)b.position.x+=120;scene.add(b);groundMeshes.push(b);}
}

/* ---------- car ---------- */
const car = new THREE.Group(); scene.add(car);
const carModel = new THREE.Group(); car.add(carModel);
new GLTFLoader().load('models/bl-sedan.glb',g=>{carModel.add(g.scene);},undefined,()=>{const b=new THREE.Mesh(new THREE.BoxGeometry(1.9,1.2,4.5),new THREE.MeshStandardMaterial({color:0xd94a3a}));b.position.y=.8;carModel.add(b);});
const bc=document.createElement('canvas');bc.width=bc.height=128;{const c=bc.getContext('2d'),g=c.createRadialGradient(64,64,6,64,64,62);g.addColorStop(0,'rgba(0,0,0,.65)');g.addColorStop(1,'rgba(0,0,0,0)');c.fillStyle=g;c.fillRect(0,0,128,128);}
const floorCatch=new THREE.Mesh(new THREE.PlaneGeometry(1600,1600),new THREE.MeshBasicMaterial({color:0x5d5b57})); floorCatch.rotation.x=-Math.PI/2; floorCatch.renderOrder=-5; scene.add(floorCatch);
const blob = new THREE.Mesh(new THREE.PlaneGeometry(3.6,6.2),new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(bc),transparent:true,depthWrite:false}));
blob.rotation.x=-Math.PI/2; scene.add(blob);

/* ---------- ground queries ---------- */
const ray = new THREE.Raycaster(); const DOWN=new THREE.Vector3(0,-1,0);
function refreshMeshes(){ if(MOCK||!tiles)return; groundMeshes.length=0; tiles.group.traverseVisible(o=>{ if(o.isMesh) groundMeshes.push(o); }); }
setInterval(refreshMeshes,120);
function groundAt(x,y,z,reach){ ray.set(new THREE.Vector3(x,y,z),DOWN); ray.far=reach; const h=ray.intersectObjects(groundMeshes,false); return h.length?h[0]:null; }
function lowestGround(x,z){ ray.set(new THREE.Vector3(x,1500,z),DOWN); ray.far=2000; const h=ray.intersectObjects(groundMeshes,false); return h.length?h[h.length-1]:null; }
function wallAhead(p,fwd,d){ ray.set(new THREE.Vector3(p.x,p.y+1.0,p.z),fwd); ray.far=d; const h=ray.intersectObjects(groundMeshes,false); if(!h.length)return null; const n=h[0].face?h[0].face.normal.clone().transformDirection(h[0].object.matrixWorld):new THREE.Vector3(0,0,1); return Math.abs(n.y)<0.55?h[0]:null; }


/* ---------- road graph (names, widths, one-way) ---------- */
const NODES=new Map(); const NK=(x,z)=>Math.round(x/3)+','+Math.round(z/3);
function nodeFor(x,z){ const k=NK(x,z); let n=NODES.get(k); if(!n){ n={x,z,out:[],inc:[],roads:new Set(),names:new Set(),k}; NODES.set(k,n);} return n; }
const SIGS=[], STOPS=[];
const MAJ={pr:1,se:1,te:1}, VMAX={mw:26,mo:16,pr:13,se:12,te:11,re:8,un:8};
function buildGraph(){
  ROADS.forEach((r,ri)=>{ const p=r.p; for(let i=0;i+3<p.length;i+=2){ const a=nodeFor(p[i],p[i+1]), b=nodeFor(p[i+2],p[i+3]); if(a===b)continue;
    const dx=p[i+2]-p[i], dz=p[i+3]-p[i+1], len=Math.hypot(dx,dz); if(len<.8)continue;
    const w=Math.max(6,r.w||8);
    const add=(u,v,ux,uz,x0,z0,x1,z1)=>{ const e={a:u,b:v,x0,z0,x1,z1,dx:ux,dz:uz,len,w,c:r.c,ri,ow:r.ow,br:r.br}; u.out.push(e); v.inc.push(e); u.roads.add(ri); v.roads.add(ri); if(r.n){u.names.add(r.n);v.names.add(r.n);} };
    add(a,b,dx/len,dz/len,p[i],p[i+1],p[i+2],p[i+3]); if(!r.ow) add(b,a,-dx/len,-dz/len,p[i+2],p[i+3],p[i],p[i+1]); } });
  NODES.forEach(n=>{ n.junc=n.roads.size>=2||(n.out.length+n.inc.length)>=5; });
  const cand=[]; NODES.forEach(n=>{ if(n.roads.size<2||n.names.size<2)return; let maj=0,bad=false; n.out.concat(n.inc).forEach(e=>{ if(MAJ[e.c])maj++; if(e.c==='mw'||e.c==='mo')bad=true; });
    if(maj>=2&&!bad&&n.inc.length>=2)cand.push([maj,n]); });
  cand.sort((a,b)=>b[0]-a[0]); const used=[];
  for(const [,n] of cand){ if(used.some(u=>Math.hypot(u.x-n.x,u.z-n.z)<30))continue; used.push(n); }
  used.forEach((n,i)=>{ n.sig=true; n.off=(i*7.3)%26; const t0=n.inc[0]; n.inc.forEach(e=>{ e.sn=n; e.sg=Math.abs(e.dx*t0.dx+e.dz*t0.dz)>.7?0:1; }); SIGS.push({node:n,built:false}); });
  NODES.forEach(n=>{ if(n.sig||!n.junc||n.roads.size<2)return; let hasMaj=false; n.out.concat(n.inc).forEach(e=>{if(e.c==='pr'||e.c==='se')hasMaj=true;});
    if(!hasMaj)return; n.inc.forEach(e=>{ if((e.c==='re'||e.c==='un')&&!e.ow){ e.stopSign=true; STOPS.push({node:n,e,built:false}); } }); });
}
function nearJunction(x,z,r){ const c=Math.ceil(r/3), cx=Math.round(x/3), cz=Math.round(z/3); let best=1e9;
  for(let i=-c;i<=c;i++)for(let j=-c;j<=c;j++){ const n=NODES.get((cx+i)+','+(cz+j)); if(n&&n.junc){ const d=Math.hypot(n.x-x,n.z-z); if(d<best)best=d; } } return best<=r; }
const CYC=26;
function sigState(n,g,T){ const tt=((T+n.off+13*g)%CYC+CYC)%CYC; return tt<10?'G':tt<12.5?'Y':'R'; }

/* ---------- clean asphalt ribbons draped on the real road network ---------- */
const WID={mw:15,mo:11,pr:12,se:11,te:10,re:8,un:8};
const roadGroup=new THREE.Group(); scene.add(roadGroup); const roadMeshes=[];
const rtexCache=new Map(), rmatCache=new Map();
function swOf(c){ return (c==='mw'||c==='mo')?1.0:2.2; }
function roadTex(w,c,ow){ const key=w+c+ow; let t=rtexCache.get(key); if(t)return t;
  const SW=swOf(c), Wt=w+2*SW, cv=document.createElement('canvas'); cv.width=256; cv.height=128; const x=cv.getContext('2d'); const px=m=>m/Wt*256;
  const hw=(c==='mw'||c==='mo'); x.fillStyle=hw?'#4a4b4d':'#8d8e89'; x.fillRect(0,0,256,128);
  if(!hw){ x.fillStyle='rgba(0,0,0,.16)'; for(let y=0;y<128;y+=16){ x.fillRect(0,y,px(SW),1); x.fillRect(256-px(SW),y,px(SW),1); } x.fillStyle='#b9b9b2'; x.fillRect(px(SW)-3,0,3,128); x.fillRect(256-px(SW),0,3,128); }
  x.fillStyle='#303337'; x.fillRect(px(SW),0,px(w),128);
  for(let i=0;i<1800;i++){ const v=Math.random()<.5?0:255; x.fillStyle='rgba('+v+','+v+','+v+',.04)'; x.fillRect(px(SW)+Math.random()*px(w),Math.random()*128,2,2); }
  x.fillStyle='rgba(0,0,0,.10)'; const lanes=ow?Math.max(1,Math.round(w/3.4)):2; for(let l=0;l<lanes;l++){ const cx=px(SW)+px(w)*((l+.5)/lanes); x.fillRect(cx-px(.5)-px(.35),0,px(.28),128); x.fillRect(cx+px(.35)+px(.22),0,px(.28),128); }
  x.fillStyle='rgba(20,20,22,.35)'; for(let i=0;i<5;i++){ x.fillRect(px(SW)+Math.random()*px(w),Math.random()*128,1,10+Math.random()*30); }
  x.fillStyle='#e6e6df'; x.fillRect(px(SW+.35),0,Math.max(2,px(.14)),128); x.fillRect(px(SW+w-.5),0,Math.max(2,px(.14)),128);
  const mid=px(SW+w/2);
  if(!ow){ x.fillStyle='#e2b52b'; x.fillRect(mid-px(.2),0,Math.max(2,px(.12)),128); x.fillRect(mid+px(.08),0,Math.max(2,px(.12)),128); if(w>=11){ x.fillStyle='#e6e6df'; [.25,.75].forEach(f=>x.fillRect(px(SW+w*f)-1,0,2,36)); } }
  else if(w>=9){ x.fillStyle='#e6e6df'; const n=Math.max(1,Math.round(w/3.6)-1); for(let l=1;l<=n;l++){ const cx=px(SW+w*l/(n+1)); x.fillRect(cx-1,0,2,40); } }
  t=new THREE.CanvasTexture(cv); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=8; rtexCache.set(key,t); return t; }
const fillMat=new THREE.MeshStandardMaterial({color:0x2d2f33,roughness:.96,metalness:0,side:THREE.DoubleSide,colorWrite:false,depthWrite:false,polygonOffset:true,polygonOffsetFactor:5,polygonOffsetUnits:5});
const deckMat=new THREE.MeshStandardMaterial({color:0x4b4d51,roughness:.95,metalness:0,side:THREE.DoubleSide});
function roadMat(w,c,ow,br){ const k=w+c+ow+(br?'B':''); let m=rmatCache.get(k); if(!m){ const o=-(2+w*0.35); m=new THREE.MeshBasicMaterial({map:roadTex(w,c,ow),side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:o,polygonOffsetUnits:o}); m.toneMapped=false; rmatCache.set(k,m); } return m; }
const hcache=new Map(); const hk=(x,z)=>Math.round(x/5)+','+Math.round(z/5);
function refY(x,z){ for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){const v=hcache.get(hk(x+i*5,z+j*5)); if(v!==undefined)return v;} return S.gy; }
function knownY(x,z){ for(let i=-1;i<=1;i++)for(let j=-1;j<=1;j++){ if(hcache.get(hk(x+i*5,z+j*5))!==undefined)return true; } return false; }
function sampleY(x,z,br){ const r=refY(x,z); if(br){ const gb=groundAt(x,r+70,z,140); if(gb)return gb.point.y; } let g=groundAt(x,r+4.5,z,26); if(!g)g=groundAt(x,r+40,z,90); if(!g)return r; return g.point.y; }
const done=new Set(), jobs=[]; let jobBusy=null;
function queueChunks(){ if(!roadsReady||!S.ready)return; const cx=Math.floor(S.pos.x/CELL), cz=Math.floor(S.pos.z/CELL), R=5;
  const want=[]; for(let i=-R;i<=R;i++)for(let j=-R;j<=R;j++){const k=(cx+i)+','+(cz+j); if(done.has(k)||!grid.has(k))continue; want.push([i*i+j*j,k]);}
  want.sort((a,b)=>a[0]-b[0]); for(const [,k] of want.slice(0,6)){ if(jobs.some(j=>j.k===k))continue; jobs.push({k,segs:[...grid.get(k)].filter(sg=>!sg.built),si:0,out:[]}); } }
function buildJob(j){ const groups=new Map();
  for(const o of j.out){ const {w,c,ow,pts,br,sg:osg}=o; osg.meshed=true; const key=w+c+ow+(br?'B':''); let G=groups.get(key); if(!G){G={P:[],U:[],I:[],w,c,ow,br};groups.set(key,G);} const {P,U,I}=G;
    const SW=swOf(c), W=w+2*SW, sf=SW/W, base=P.length/3; let dist=0;
    for(let i=0;i<pts.length;i++){ const p=pts[i]; if(i)dist+=Math.hypot(p.x-pts[i-1].x,p.z-pts[i-1].z);
      const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)]; let dx=b.x-a.x,dz=b.z-a.z; const L=Math.hypot(dx,dz)||1; dx/=L;dz/=L; const nx=-dz,nz=dx;
      const near=nearJunction(p.x,p.z,12)||c==='mw'||c==='mo'; const sw=near&&!(c==='mw'||c==='mo')?0:SW; const hs=near?0:.14;
      const offs=[-(w/2+sw),-(w/2),-(w/2),w/2,w/2,w/2+sw], dys=[hs+.05,hs+.05,.05,.05,hs+.05,hs+.05], us=near&&!(c==='mw'||c==='mo')?[sf,sf,sf,1-sf,1-sf,1-sf]:[0,sf,sf,1-sf,1-sf,1];
      for(let k=0;k<6;k++){ P.push(p.x+nx*offs[k],p.y+dys[k],p.z+nz*offs[k]); U.push(us[k],dist/12); }
      if(i){ const q=base+(i-1)*6, r=base+i*6; for(let k=0;k<5;k++){ I.push(q+k,q+k+1,r+k,q+k+1,r+k+1,r+k); } } } }
  groups.forEach(G=>{ if(!G.P.length)return; const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(G.P,3)); g.setAttribute('uv',new THREE.Float32BufferAttribute(G.U,2)); g.setIndex(G.I); g.computeVertexNormals(); g.computeBoundingSphere();
    const m=new THREE.Mesh(g,roadMat(G.w,G.c,G.ow,G.br)); if(G.br)m.userData.br=true; roadGroup.add(m); roadMeshes.push(m); }); }
function pumpRoads(){ const t0=performance.now(); while(performance.now()-t0<3){ if(!jobBusy){ jobBusy=jobs.shift(); if(!jobBusy)return; }
    const j=jobBusy; if(j.si>=j.segs.length){ buildJob(j); done.add(j.k); jobBusy=null; continue; }
    const sg=j.segs[j.si++]; if(sg.built)continue; sg.built=true;
    const L=Math.hypot(sg[2]-sg[0],sg[3]-sg[1]); const n=Math.max(1,Math.ceil(L/6)); const pts=[];
    for(let i=0;i<=n;i++){ const x=sg[0]+(sg[2]-sg[0])*i/n, z=sg[1]+(sg[3]-sg[1])*i/n; pts.push({x,z,y:0}); }
    const isBr=!!ROADS[sg[5]].br; if(isBr){ const r0=ROADS[sg[5]]; const q=r0.p; if(!r0.__ye){ r0.__ye=[sampleY(q[0],q[1],false),sampleY(q[q.length-2],q[q.length-1],false)]; } const dx=q[q.length-2]-q[0], dz=q[q.length-1]-q[1], LL=dx*dx+dz*dz+1e-6; for(const p of pts){ let t=((p.x-q[0])*dx+(p.z-q[1])*dz)/LL; t=Math.max(0,Math.min(1,t)); p.y=r0.__ye[0]+(r0.__ye[1]-r0.__ye[0])*t+.3; } } else for(const p of pts){ p.y=sampleY(p.x,p.z,false); }
    let ys=pts.map(p=>p.y); for(let i=0;i<pts.length;i++){ const w=ys.slice(Math.max(0,i-2),i+3).sort((a,b)=>a-b); pts[i].y=w[w.length>>1]; } for(let pass=0;pass<2;pass++){ ys=pts.map(p=>p.y); for(let i=0;i<pts.length;i++){ let t=0,c=0; for(let k=Math.max(0,i-2);k<=Math.min(pts.length-1,i+2);k++){t+=ys[k];c++;} pts[i].y=t/c; } } if(!isBr)for(let i=0;i<pts.length;i++)hcache.set(hk(pts[i].x,pts[i].z),pts[i].y);
    sg.ya=pts[0].y; sg.yb=pts[pts.length-1].y; const rd=ROADS[sg[5]]; const w=Math.max(6,rd.w||8); j.out.push({w,c:sg[4],ow:rd.ow,pts,br:isBr,sg});
    addTrees(sg,pts,w,rd); addSpeedSign(sg,pts,w,rd); } }
function roadGround(x,y,z){ if(!roadMeshes.length)return null; ray.set(new THREE.Vector3(x,y,z),DOWN); ray.far=8; const h=ray.intersectObjects(roadMeshes,false); return h.length?h[0]:null; }

/* ---------- shader-cut corridor uniforms ---------- */
let cutT=0;
function updateCut(dt){ if(!cutUref||!roadsReady)return; cutT-=dt; if(cutT>0)return; cutT=.35;
  const cx=Math.floor(S.pos.x/CELL), cz=Math.floor(S.pos.z/CELL), set=new Set(), arr=[];
  for(let i=-3;i<=3;i++)for(let j=-3;j<=3;j++){const a=grid.get((cx+i)+','+(cz+j)); if(!a)continue; for(const sg of a){ if(set.has(sg))continue; set.add(sg); if(ROADS[sg[5]].br||sg.ya===undefined||!sg.meshed)continue;
    const mx=(sg[0]+sg[2])/2,mz=(sg[1]+sg[3])/2; arr.push([ (mx-S.pos.x)**2+(mz-S.pos.z)**2, sg ]); } }
  arr.sort((a,b)=>a[0]-b[0]); const n=Math.min(24,arr.length);
  for(let i=0;i<n;i++){ const sg=arr[i][1], w=Math.max(6,ROADS[sg[5]].w||8); cutUref.uSeg.value[i].set(sg[0],sg[1],sg[2],sg[3]); cutUref.uHW.value[i]=w/2+2.0; cutUref.uSegY.value[i].set(sg.ya,sg.yb); }
  cutUref.uN.value=n; cutUref.uPXZ.value.set(S.pos.x,S.pos.z); cutUref.uPY.value=S.gy; }

/* ---------- helpers for merged props ---------- */
const _mt=new THREE.Matrix4(), _qt=new THREE.Quaternion(), _eu=new THREE.Euler(), _v1=new THREE.Vector3(), _v3=new THREE.Vector3(1,1,1);
function addPart(list,geo,x,y,z,ry,col){ const g=geo.clone(); _qt.setFromEuler(_eu.set(0,ry,0)); g.applyMatrix4(_mt.compose(_v1.set(x,y,z),_qt,_v3)); const n=g.attributes.position.count; const c=new Float32Array(n*3); for(let i=0;i<n;i++){c[i*3]=col[0];c[i*3+1]=col[1];c[i*3+2]=col[2];} g.setAttribute('color',new THREE.BufferAttribute(c,3)); if(g.attributes.uv)g.deleteAttribute('uv'); list.push(g); return n; }
const G_BOX=new THREE.BoxGeometry(1,1,1), G_CYL=new THREE.CylinderGeometry(1,1,1,8), G_DISC=new THREE.CircleGeometry(.14,12);
function boxG(sx,sy,sz){ const g=G_BOX.clone(); g.scale(sx,sy,sz); return g; }
function cylG(r,h){ const g=G_CYL.clone(); g.scale(r,h,r); return g; }
const sigPoleMat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.55,metalness:.4});
const lensMat=new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false});
const markMat=new THREE.MeshBasicMaterial({color:0xe9e9e2,polygonOffset:true,polygonOffsetFactor:-6,polygonOffsetUnits:-6,toneMapped:false});
const propGroup=new THREE.Group(); scene.add(propGroup);
const rightOf=(tx,tz)=>[-tz,tx];
function signCanvas(text,kind){ const c=document.createElement('canvas'); const g=(()=>{ if(kind==='street'){c.width=512;c.height=96;} else if(kind==='speed'){c.width=256;c.height=320;} else {c.width=256;c.height=256;} return c.getContext('2d'); })();
  if(kind==='street'){ g.fillStyle='#0d5a3a'; g.fillRect(0,0,512,96); g.strokeStyle='#f3f3f3'; g.lineWidth=4; g.strokeRect(5,5,502,86); g.fillStyle='#f3f3f3'; let fs=54; g.font='700 '+fs+'px Arial,sans-serif'; g.textAlign='center'; g.textBaseline='middle'; while(g.measureText(text).width>470&&fs>20){fs-=2;g.font='700 '+fs+'px Arial,sans-serif';} g.fillText(text.toUpperCase(),256,50); }
  else if(kind==='speed'){ g.fillStyle='#f4f4f0'; g.fillRect(0,0,256,320); g.strokeStyle='#111'; g.lineWidth=10; g.strokeRect(8,8,240,304); g.fillStyle='#111'; g.textAlign='center'; g.font='800 52px Arial'; g.fillText('SPEED',128,76); g.fillText('LIMIT',128,132); g.font='800 130px Arial'; g.fillText(text,128,276); }
  else { g.clearRect(0,0,256,256); g.beginPath(); for(let i=0;i<8;i++){const a=Math.PI/8+i*Math.PI/4; g.lineTo(128+120*Math.cos(a),128+120*Math.sin(a));} g.closePath(); g.fillStyle='#fff'; g.fill(); g.beginPath(); for(let i=0;i<8;i++){const a=Math.PI/8+i*Math.PI/4; g.lineTo(128+108*Math.cos(a),128+108*Math.sin(a));} g.closePath(); g.fillStyle='#c4161c'; g.fill(); g.fillStyle='#fff'; g.font='800 84px Arial'; g.textAlign='center'; g.textBaseline='middle'; g.fillText('STOP',128,134); }
  const t=new THREE.CanvasTexture(c); t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=8; return t; }
const signMatCache=new Map(); function signMat(text,kind){ const k=kind+text; let m=signMatCache.get(k); if(!m){ m=new THREE.MeshBasicMaterial({map:signCanvas(text,kind),toneMapped:false,side:THREE.DoubleSide,transparent:kind==='stop',alphaTest:kind==='stop'?.3:0}); signMatCache.set(k,m);} return m; }
const postMat=new THREE.MeshStandardMaterial({color:0x8d9399,metalness:.6,roughness:.45});
function signPost(x,y,z,fx,fz,kind,text,w,h,ph){ const gr=new THREE.Group(); const post=new THREE.Mesh(new THREE.CylinderGeometry(.045,.05,ph,6),postMat); post.position.y=ph/2; gr.add(post);
  const pl=new THREE.Mesh(new THREE.PlaneGeometry(w,h),signMat(text,kind)); pl.position.set(0,ph-h/2+.1,.06); gr.add(pl); gr.position.set(x,y,z); gr.rotation.y=Math.atan2(fx,fz); propGroup.add(gr); }
function addSpeedSign(sg,pts,w,rd){ const c=sg[4]; if(c==='re'||c==='un'||rd.br)return; const L=Math.hypot(sg[2]-sg[0],sg[3]-sg[1]); const hsh=hash2(sg[0],sg[1]); if(hsh>Math.min(1,L/230))return;
  const dx=(sg[2]-sg[0])/L, dz=(sg[3]-sg[1])/L; const mi=pts[pts.length>>1]; if(nearJunction(mi.x,mi.z,16))return; const fwd=rd.ow||hash2(sg[1],sg[0])>.5; const tx=fwd?dx:-dx, tz=fwd?dz:-dz; const r=rightOf(tx,tz);
  const lim={mw:'65',mo:'45',pr:'35',se:'35',te:'30'}[c]||'25'; const off=w/2+(c==='mw'?2.5:3.6);
  signPost(mi.x+r[0]*off,mi.y+.1,mi.z+r[1]*off,-tx,-tz,'speed',lim,.75,.94,2.4); }
function hash2(x,z){ const s=Math.sin(x*12.9898+z*78.233)*43758.5453; return s-Math.floor(s); }

/* ---------- traffic signals ---------- */
const LC={R:[1,.1,.08],Y:[1,.78,.1],G:[.1,1,.3]}, DIMF=.1;
function buildSignal(sg){ const n=sg.node; const y0=refY(n.x,n.z); const poleG=[], lensG=[], markG=[]; sg.heads=[]; let lensV=0;
  const dark=[.17,.18,.2], housing=[.1,.11,.12];
  n.inc.forEach((e,idx)=>{ const tx=e.dx, tz=e.dz, ux=-tx, uz=-tz, r=rightOf(tx,tz);
    let ch=4; n.inc.forEach(f=>{ if(f.sg!==e.sg)ch=Math.max(ch,f.w/2); }); n.out.forEach(f=>{ if(Math.abs(f.dx*tx+f.dz*tz)<.7)ch=Math.max(ch,f.w/2); });
    const px=n.x+tx*(ch+2.4)+r[0]*(e.w/2+1.5), pz=n.z+tz*(ch+2.4)+r[1]*(e.w/2+1.5); const py=refY(px,pz);
    addPart(poleG,cylG(.13,7.2),px,py+3.6,pz,0,dark); addPart(poleG,cylG(.2,.6),px,py+.3,pz,0,dark);
    const armL=Math.min(Math.max(e.w*.8,6),11), ax=-r[0], az=-r[1], ry=Math.atan2(ux,uz), armY=py+6.9;
    addPart(poleG,boxG(.16,.16,armL),px+ax*armL/2,armY,pz+az*armL/2,Math.atan2(ax,az),dark);
    const lanes=e.ow?Math.max(1,Math.round(e.w/3.4)):Math.max(1,Math.round(e.w/6.8)); const heads=Math.min(3,lanes);
    for(let h=0;h<heads;h++){ const dd=e.ow?armL*(.25+.5*h/Math.max(1,heads-1)):(e.w*.5-.2)*( .35+.55*h/Math.max(1,heads-1))+e.w*.0; const hx=px+ax*dd, hz=pz+az*dd, hy=armY-.95;
      addPart(poleG,boxG(.03,.7,.03),hx,armY-.35,hz,ry,dark);
      addPart(poleG,boxG(.95,1.78,.05),hx-ux*.2,hy,hz-uz*.2,ry,[.9,.72,.08]); addPart(poleG,boxG(.84,1.66,.05),hx-ux*.17,hy,hz-uz*.17,ry,[.04,.04,.04]);
      addPart(poleG,boxG(.42,1.22,.34),hx,hy,hz,ry,housing); for(let k=0;k<3;k++){ addPart(poleG,boxG(.34,.04,.2),hx+ux*.2,hy+.4-k*.4+.18,hz+uz*.2,ry,[.03,.03,.03]); }
      const ls=lensV; for(let k=0;k<3;k++){ lensV+=addPart(lensG,G_DISC,hx+ux*.19,hy+.4-k*.4,hz+uz*.19,ry,[.1,.1,.1]); } sg.heads.push({g:e.sg,start:ls,st:''}); }
    // crosswalk + stop line
    const D=ch+4.6; const stopCx=n.x+ux*D+(e.ow?0:r[0]*e.w/4), stopCz=n.z+uz*D+(e.ow?0:r[1]*e.w/4), sl=e.ow?e.w-.8:e.w/2-.5; const rya=Math.atan2(-r[1],r[0]);
    addPart(markG,boxG(sl,.03,.5),stopCx,refY(stopCx,stopCz)+.3,stopCz,rya,[1,1,1]);
    for(let s=-(e.w/2-.7); s<=e.w/2-.6; s+=.95){ const cx=n.x+ux*(ch+2.0)+r[0]*s, cz=n.z+uz*(ch+2.0)+r[1]*s; addPart(markG,boxG(.45,.03,2.8),cx,refY(cx,cz)+.3,cz,Math.atan2(ux,uz),[1,1,1]); }
    if(idx<2){ const cross=Array.from(n.names).filter(nm=>nm!==ROADS[e.ri].n)[0]||ROADS[e.ri].n; if(cross){ const pl=new THREE.Mesh(new THREE.PlaneGeometry(2.4,.46),signMat(cross,'street')); pl.position.set(px,py+7.0,pz); pl.rotation.y=Math.atan2(ux,uz); propGroup.add(pl); } }
  });
  const merge=(list)=>{ if(!list.length)return null; return mergeGeometries(list,false); };
  const pg=merge(poleG); if(pg){ const m=new THREE.Mesh(pg,sigPoleMat); propGroup.add(m); }
  const lg=merge(lensG); if(lg){ sg.lensGeo=lg; const m=new THREE.Mesh(lg,lensMat); m.frustumCulled=false; propGroup.add(m); }
  const mg=merge(markG); if(mg){ propGroup.add(new THREE.Mesh(mg,markMat)); }
  sg.built=true; }
function updateLens(sg,T){ if(!sg.lensGeo)return; const col=sg.lensGeo.attributes.color; let dirty=false; const per=13;
  sg.heads.forEach(h=>{ const st=sigState(sg.node,h.g,T); if(st===h.st)return; h.st=st; dirty=true; const order=['R','Y','G']; for(let k=0;k<3;k++){ const c=LC[order[k]], on=order[k]===st, f=on?1:DIMF; for(let v=0;v<per;v++){ const i=(h.start+k*per+v); col.setXYZ(i,c[0]*f,c[1]*f,c[2]*f); } } });
  if(dirty)col.needsUpdate=true; }
function buildStop(st){ const n=st.node, e=st.e; const tx=e.dx,tz=e.dz,ux=-tx,uz=-tz,r=rightOf(tx,tz); const px=n.x+ux*6.8+r[0]*(e.w/2+1.3), pz=n.z+uz*6.8+r[1]*(e.w/2+1.3);
  signPost(px,refY(px,pz)+.1,pz,ux,uz,'stop','STOP',.78,.78,2.3);
  const cx=n.x+ux*7.5+(e.ow?0:r[0]*e.w/4), cz=n.z+uz*7.5+(e.ow?0:r[1]*e.w/4); const m=new THREE.Mesh(new THREE.BoxGeometry(e.w/2-.5,.03,.45),markMat); m.position.set(cx,refY(cx,cz)+.3,cz); m.rotation.y=Math.atan2(-r[1],r[0]); propGroup.add(m); st.built=true; }
let propT=0, lensT=0;
function propsStep(dt){ if(!roadsReady||!S.ready)return; propT-=dt; if(propT<=0){ propT=.6;
    for(const sg of SIGS){ if(sg.built)continue; const d=Math.hypot(sg.node.x-S.pos.x,sg.node.z-S.pos.z); if(d<240&&knownY(sg.node.x,sg.node.z))buildSignal(sg); }
    for(const st of STOPS){ if(st.built)continue; const d=Math.hypot(st.node.x-S.pos.x,st.node.z-S.pos.z); if(d<200&&knownY(st.node.x,st.node.z))buildStop(st); } }
  lensT-=dt; if(lensT<=0){ lensT=.25; const T=performance.now()/1000; for(const sg of SIGS){ if(sg.built)updateLens(sg,T); } } }

/* ---------- trees ---------- */
const TCAP=6000; let tCount=0;
const crownGeo=(()=>{ const list=[]; const off=[[0,0,0,1.0],[.55,-.15,.2,.72],[-.5,-.1,-.25,.74],[.1,.5,-.1,.62],[-.15,.3,.5,.6]]; for(const o of off){ const g=new THREE.IcosahedronGeometry(o[3],2); const p=g.attributes.position; const nr=new Float32Array(p.count*3); for(let i=0;i<p.count;i++){ const nx=p.getX(i),ny=p.getY(i),nz=p.getZ(i); const k=1+.12*Math.sin(nx*5+ny*3)*Math.cos(nz*4); const X=nx*k+o[0],Y=ny*k*.9+o[1],Z=nz*k+o[2]; p.setXYZ(i,X,Y,Z); const dx=X-o[0],dy=Y-o[1],dz=Z-o[2],l=Math.hypot(dx,dy,dz)||1; nr[i*3]=dx/l;nr[i*3+1]=dy/l;nr[i*3+2]=dz/l; } g.setAttribute('normal',new THREE.BufferAttribute(nr,3)); g.deleteAttribute('uv'); list.push(g); }
  return mergeGeometries(list,false); })();
const crownMesh=new THREE.InstancedMesh(crownGeo,new THREE.MeshLambertMaterial({color:0xffffff}),TCAP); crownMesh.count=0; crownMesh.frustumCulled=false; scene.add(crownMesh);
const trunkMesh=new THREE.InstancedMesh(new THREE.CylinderGeometry(.14,.22,1,6),new THREE.MeshLambertMaterial({color:0x4a3a2c}),TCAP); trunkMesh.count=0; trunkMesh.frustumCulled=false; scene.add(trunkMesh);
const TCOL=[0x3f6b2e,0x4d7a34,0x5a8a3a,0x36602a,0x6b8f3c,0x7a8a3a,0x4a6e36]; const _tm=new THREE.Matrix4(), _tc=new THREE.Color();
function plantTree(x,y,z,s){ if(tCount>=TCAP)return; const th=2.4+s*1.2, cr=1.5+s*1.0;
  _tm.compose(_v1.set(x,y+th/2,z),_qt.identity(),_v3.set(1,th,1)); trunkMesh.setMatrixAt(tCount,_tm);
  _eu.set(0,s*20,0); _qt.setFromEuler(_eu); _tm.compose(_v1.set(x,y+th+cr*.55,z),_qt,_v3.set(cr,cr*(.85+s*.2),cr)); crownMesh.setMatrixAt(tCount,_tm);
  _tc.setHex(TCOL[Math.floor(s*997)%TCOL.length]); _tc.offsetHSL(0,0,(s-.5)*.06); crownMesh.setColorAt(tCount,_tc);
  tCount++; trunkMesh.count=crownMesh.count=tCount; trunkMesh.instanceMatrix.needsUpdate=true; crownMesh.instanceMatrix.needsUpdate=true; if(crownMesh.instanceColor)crownMesh.instanceColor.needsUpdate=true; }
function addTrees(sg,pts,w,rd){ const c=sg[4]; if(c==='mw'||c==='mo'||rd.br||w<7)return; let acc=hash2(sg[0],sg[3])*14;
  for(let i=1;i<pts.length;i++){ const a=pts[i-1],b=pts[i]; const L=Math.hypot(b.x-a.x,b.z-a.z); if(!L)continue; acc+=L; if(acc<11)continue; acc=0;
    const dx=(b.x-a.x)/L, dz=(b.z-a.z)/L, nx=-dz, nz=dx;
    [1,-1].forEach(side=>{ const hs=hash2(b.x*1.7+side,b.z*2.3); if(hs>.86)return; const off=w/2+2.2+2.4*hash2(b.z,b.x+side); const x=b.x+nx*off*side, z=b.z+nz*off*side; if(nearJunction(x,z,13))return; if(FPREP&&bldHit(x,z))return;
      let ty=b.y; if(!MOCK){ const gh=groundAt(x,b.y+7,z,16); if(!gh)return; if(gh.face){ const nn=gh.face.normal.clone().transformDirection(gh.object.matrixWorld); if(nn.y<0.9)return; } ty=gh.point.y; if(Math.abs(ty-b.y)>2.5||Math.abs(ty-S.gy)>9)return; } plantTree(x,ty+.14,z,hash2(x,z)); }); } }

/* ---------- AI traffic ---------- */
const AIS=[]; const aiProtos=[]; let aiSpawnCd=0, aiFrame=0;
const AIDEF=[['bl-sedan',4.6,35],['bl-suv',4.9,30],['bl-taxi',4.6,15],['bl-police',4.8,10],['bl-sedan',4.6,10]];
AIDEF.forEach(d=>{ new GLTFLoader().load('models/'+d[0]+'.glb',g=>{ const root=new THREE.Group(); root.add(g.scene); const bb=new THREE.Box3().setFromObject(g.scene), sz=bb.getSize(new THREE.Vector3()); if(sz.x>sz.z*1.3)g.scene.rotation.y=Math.PI/2; const bb2=new THREE.Box3().setFromObject(root); const s2=bb2.getSize(new THREE.Vector3()); const sc=d[1]/Math.max(s2.x,s2.z); root.scale.setScalar(sc); const bb3=new THREE.Box3().setFromObject(root); root.position.y=-bb3.min.y; const wrap=new THREE.Group(); wrap.add(root); aiProtos.push({obj:wrap,w:d[2]}); }); });
const NODEARR=[]; function nodeList(){ if(!NODEARR.length)NODES.forEach(n=>{ if(n.out.length)NODEARR.push(n); }); return NODEARR; }
function pickNext(e){ const n=e.b; const opts=n.out.filter(f=>!(f.b===e.a&&f.ri===e.ri)&&f.c!=='mw'||false); let list=n.out.filter(f=>f.b!==e.a); if(!list.length)list=n.out.filter(f=>f.b===e.a); if(!list.length)return null; let tot=0; const ws=list.map(f=>{ const d=f.dx*e.dx+f.dz*e.dz; const wt=d>.85?3:d>.3?1:d>-.3?1:.1; tot+=wt; return wt; }); let r=Math.random()*tot; for(let i=0;i<list.length;i++){ r-=ws[i]; if(r<=0)return list[i]; } return list[list.length-1]; }
function aiSpawn(){ const L=nodeList(); if(!L.length||!aiProtos.length)return;
  for(let tries=0;tries<40;tries++){ const n=L[(Math.random()*L.length)|0]; const d=Math.hypot(n.x-S.pos.x,n.z-S.pos.z); if(d<70||d>250)continue; if(!knownY(n.x,n.z))continue; const outs=n.out.filter(e=>e.c!=='mw'&&e.c!=='mo'&&!e.br); if(!outs.length)continue; const e=outs[(Math.random()*outs.length)|0];
    const s0=Math.min(e.len*.5,Math.random()*Math.max(1,e.len-4)); const lane=e.ow?0:Math.max(1.7,e.w*.22); const r=rightOf(e.dx,e.dz); const x=e.x0+e.dx*s0+r[0]*lane, z=e.z0+e.dz*s0+r[1]*lane;
    if(AIS.some(a=>Math.hypot(a.x-x,a.z-z)<12))continue; let tot=0; aiProtos.forEach(p=>tot+=p.w); let rr=Math.random()*tot, proto=aiProtos[0]; for(const p of aiProtos){ rr-=p.w; if(rr<=0){proto=p;break;} }
    const obj=proto.obj.clone(true); propGroup.add(obj); const y=refY(x,z)+.22; const yaw=Math.atan2(e.dx,e.dz);
    AIS.push({obj,e,next:pickNext(e),s:s0,v:Math.min(8,VMAX[e.c]||8),x,y,z,yaw,wait:0,cleared:null,vmax:(VMAX[e.c]||9)*(.85+Math.random()*.25)}); return; } }
function aiDespawn(a){ propGroup.remove(a.obj); const i=AIS.indexOf(a); if(i>=0)AIS.splice(i,1); }
function aiStep(dt){ if(!S.ready||!roadsReady||!aiProtos.length)return; const T=performance.now()/1000; aiFrame++;
  aiSpawnCd-=dt; if(AIS.length<20&&aiSpawnCd<=0){ aiSpawnCd=.8; aiSpawn(); }
  for(let ai=AIS.length-1;ai>=0;ai--){ const a=AIS[ai]; const e=a.e; const dEnd=e.len-a.s; const hx=e.dx,hz=e.dz; let vt=Math.min(a.vmax,(VMAX[e.c]||9));
    const n=e.b; if(n.sig&&e.sn===n){ const st=sigState(n,e.sg,T); if(st!=='G'&&dEnd>6){ const stopD=dEnd-7; const canGo=st==='Y'&&(a.v*a.v/(2*6))>stopD; if(!canGo)vt=Math.min(vt,Math.sqrt(Math.max(0,2*3.2*Math.max(0,stopD)))); } }
    if(e.stopSign&&a.cleared!==e){ if(dEnd>7.5)vt=Math.min(vt,Math.sqrt(2*3*Math.max(0,dEnd-7))+.5); else { vt=0; if(a.v<.3){ a.wait+=dt; if(a.wait>1.6){a.cleared=e;a.wait=0;} } } }
    if(a.next&&dEnd<14&&(a.next.dx*hx+a.next.dz*hz)<.9)vt=Math.min(vt,5.5);
    const chk=(ox,oz)=>{ const dx=ox-a.x,dz=oz-a.z; const d=dx*hx+dz*hz, l=Math.abs(-dx*hz+dz*hx); if(d>0&&d<12+a.v*1.4&&l<2.3)vt=Math.min(vt,Math.max(0,(d-6)*.9)); };
    chk(S.pos.x,S.pos.z); for(const o of AIS){ if(o!==a)chk(o.x,o.z); }
    if(a.v<vt)a.v=Math.min(vt,a.v+3*dt); else a.v=Math.max(vt,a.v-7*dt);
    a.s+=a.v*dt; let guard=0; while(a.s>=a.e.len&&guard++<3){ a.s-=a.e.len; if(!a.next){ aiDespawn(a); break; } a.e=a.next; a.next=pickNext(a.e); a.cleared=null; if(a.e.br){ aiDespawn(a); break; } }
    if(!AIS.includes(a))continue; const E=a.e, r=rightOf(E.dx,E.dz), lane=E.ow?0:Math.max(1.7,E.w*.22); const tx=E.x0+E.dx*a.s+r[0]*lane, tz=E.z0+E.dz*a.s+r[1]*lane; const k=Math.min(1,dt*7); a.x+=(tx-a.x)*k; a.z+=(tz-a.z)*k;
    let dy=Math.atan2(E.dx,E.dz)-a.yaw; dy=((dy+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI; a.yaw+=dy*Math.min(1,dt*6);
    if((aiFrame+ai)%3===0){ const g=roadGround(a.x,a.y+2.5,a.z); a.ty=g?g.point.y+.02:refY(a.x,a.z)+.1; } if(a.ty!==undefined)a.y+=(a.ty-a.y)*Math.min(1,dt*10);
    const dpx=a.x-S.pos.x, dpz=a.z-S.pos.z, dp=Math.hypot(dpx,dpz); if(dp<2.9&&dp>.01){ const push=(2.9-dp); S.pos.x-=dpx/dp*push*.6; S.pos.z-=dpz/dp*push*.6; S.v*=.7; a.v*=.7; }
    if(dp>340){ aiDespawn(a); continue; }
    a.obj.position.set(a.x,a.y,a.z); a.obj.rotation.y=a.yaw; } }


/* ---------- clean straight buildings from OSM footprints, heights measured from the photo mesh ---------- */
const bldGroup=new THREE.Group(); scene.add(bldGroup); let bldOn=!qs.has('nobld');
let BLD=[]; const bcell=new Map(); const BC=120;
fetch('buildings.json').then(r=>r.json()).then(a=>{ BLD=a; a.forEach((b,i)=>{ let cx=0,cz=0,n=b.p.length/2; for(let k=0;k<b.p.length;k+=2){cx+=b.p[k];cz+=b.p[k+1];} b.cx=cx/n; b.cz=cz/n; const key=Math.floor(b.cx/BC)+','+Math.floor(b.cz/BC); let l=bcell.get(key); if(!l){l=[];bcell.set(key,l);} l.push(b); }); }).catch(()=>{});
function facadeTex(kind){ const S=512,c=document.createElement('canvas'); c.width=c.height=S; const g=c.getContext('2d'); const R=(a,b)=>a+Math.random()*(b-a);
  const grad=(y,h,cs)=>{ const gr=g.createLinearGradient(0,y,0,y+h); cs.forEach((q,i)=>gr.addColorStop(i/(cs.length-1),q)); return gr; };
  if(kind==='glass'||kind==='dark'){ const D=kind==='dark'; g.fillStyle=D?'#2c3f45':'#aab9c6'; g.fillRect(0,0,S,S);
    for(let ix=0;ix<4;ix++)for(let iy=0;iy<2;iy++){ const x=ix*128+2,y=iy*256+3; g.fillStyle=grad(y,176,D?['#7fa3aa','#3f6169','#1d3238']:['#bcd7ea','#5f87aa','#2f4d68']); g.fillRect(x,y,124,176);
      g.fillStyle='rgba(255,255,255,.14)'; g.beginPath(); g.moveTo(x+10,y); g.lineTo(x+56,y); g.lineTo(x+12,y+176); g.lineTo(x,y+176); g.fill();
      g.fillStyle=D?'#1b2a2e':'#8798a6'; g.fillRect(x,y+176,124,76); g.fillStyle='rgba(0,0,0,.18)'; g.fillRect(x,y+176,124,4); }
    g.strokeStyle=D?'#14201f':'#44566a'; g.lineWidth=3; for(let ix=0;ix<=4;ix++){ g.beginPath(); g.moveTo(ix*128,0); g.lineTo(ix*128,S); g.stroke(); } }
  else if(kind==='store'){ g.fillStyle='#2a2d31'; g.fillRect(0,0,S,S); g.fillStyle=grad(120,380,['#7f98a8','#2f4658','#1b2c3a']); g.fillRect(14,150,S-28,330); g.fillStyle='rgba(255,255,255,.12)'; g.beginPath(); g.moveTo(60,150); g.lineTo(190,150); g.lineTo(90,480); g.lineTo(14,480); g.fill();
    g.fillStyle='#17191c'; g.fillRect(S/2-5,150,10,330); g.fillRect(14,300,S-28,8); g.fillStyle='#3d4147'; g.fillRect(0,0,S,120); g.fillStyle='#c9ccd1'; g.fillRect(40,52,S-80,14); g.fillStyle='#17191c'; g.fillRect(0,480,S,32); }
  else if(kind==='stone'){ g.fillStyle='#f1ece0'; g.fillRect(0,0,S,S); g.fillStyle='rgba(0,0,0,.05)'; for(let y=0;y<S;y+=32)g.fillRect(0,y,S,2);
    for(let ix=0;ix<4;ix++)for(let iy=0;iy<2;iy++){ const x=ix*128+42,y=iy*256+40; g.fillStyle='rgba(60,50,40,.35)'; g.fillRect(x-5,y-5,54,170); g.fillStyle=grad(y,160,['#6f8ba0','#3a5469']); g.fillRect(x,y,44,160); g.fillStyle='rgba(30,25,20,.55)'; g.fillRect(x+21,y,2,160); g.fillStyle='rgba(255,255,255,.9)'; g.fillRect(x-8,y-14,60,9); g.fillRect(x-8,y+161,60,7); g.fillStyle='rgba(0,0,0,.10)'; g.fillRect(x+54,y-6,16,180); g.fillRect(x-26,y-6,16,180); }
    for(let i=0;i<900;i++){ g.fillStyle='rgba(0,0,0,'+R(.01,.05)+')'; g.fillRect(R(0,S),R(0,S),R(2,6),1); } }
  else { g.fillStyle='#ebe7e3'; g.fillRect(0,0,S,S); for(let y=0;y<S;y+=9){ g.fillStyle='rgba(60,40,30,.16)'; g.fillRect(0,y,S,1.4); for(let x=((y/9)%2)*11;x<S;x+=22){ g.fillRect(x,y,1.2,9); } }
    for(let i=0;i<1400;i++){ g.fillStyle='rgba('+(R(0,1)<.5?'0,0,0':'255,255,255')+','+R(.015,.07)+')'; g.fillRect(R(0,S),R(0,S),R(4,22),R(3,8)); }
    for(let ix=0;ix<2;ix++)for(let iy=0;iy<2;iy++){ const x=ix*256+92,y=iy*256+50; g.fillStyle='rgba(30,20,15,.55)'; g.fillRect(x-6,y-6,84,150); g.fillStyle=grad(y,136,['#8fb0c8','#415e76','#26384a']); g.fillRect(x,y,72,136); g.fillStyle='rgba(255,255,255,.14)'; g.beginPath(); g.moveTo(x+6,y); g.lineTo(x+34,y); g.lineTo(x+6,y+136); g.fill(); g.fillStyle='rgba(25,25,28,.8)'; g.fillRect(x+34,y,4,136); g.fillRect(x,y+66,72,4);
      g.fillStyle='#fffdf8'; g.fillRect(x-12,y-16,96,11); g.fillRect(x-10,y+138,92,8); } }
  const t=new THREE.CanvasTexture(c); t.wrapS=t.wrapT=THREE.RepeatWrapping; t.colorSpace=THREE.SRGBColorSpace; t.anisotropy=8; return t; }
const _wm=(k)=>new THREE.MeshLambertMaterial({map:facadeTex(k),vertexColors:true,side:THREE.DoubleSide});
const wallMats={ brick:_wm('brick'), glass:_wm('glass'), dark:_wm('dark'), stone:_wm('stone'), store:_wm('store'), roof:new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide}) };
const BRICK=[0x9a4f3b,0xa85c43,0x8c4636,0xc2a37b,0xd3c3a0,0x9a9a95,0x7a3f32,0xb07a56], GLASSC=[0xffffff,0xf0f6fa,0xe3eef0,0xf4f2ee], STONEC=[0xd8cdb4,0xcfc3a8,0xe0d6c0,0xc6bba2,0xddd2b8];
function polyOutset(P,d){ const n=P.length/2; let a=0; for(let i=0;i<n;i++){const j=(i+1)%n; a+=P[i*2]*P[j*2+1]-P[j*2]*P[i*2+1];} const sgn=a>0?1:-1; const out=[];
  for(let i=0;i<n;i++){ const p=(i+n-1)%n,q=(i+1)%n; let e1x=P[i*2]-P[p*2],e1z=P[i*2+1]-P[p*2+1],e2x=P[q*2]-P[i*2],e2z=P[q*2+1]-P[i*2+1]; const l1=Math.hypot(e1x,e1z)||1,l2=Math.hypot(e2x,e2z)||1; e1x/=l1;e1z/=l1;e2x/=l2;e2z/=l2;
    let nx=(e1z+e2z)*sgn,nz=-(e1x+e2x)*sgn; const nl=Math.hypot(nx,nz)||1; nx/=nl; nz/=nl; const dotp=Math.max(.5,nx*(e1z*sgn)+nz*(-e1x*sgn)); out.push(P[i*2]+nx*d/dotp,P[i*2+1]+nz*d/dotp); } return out; }
const LANDMARKS=[
 {re:/first national/,style:'deco',tint:0xd9d1bd,tiers:[.5,.76,.9]},
 {re:/oklahoma tower/,style:'stone',tint:0xb59f86,notch:true},
 {re:/bank of oklahoma|bok/,style:'dark',tint:0xcbb8a0,notch:true},
 {re:/bancfirst/,style:'dark',tint:0xc3c8cc,notch:true},
 {re:/leadership square/,style:'glass',tint:0xffffff},
 {re:/strata/,style:'stone',tint:0xcdb89a,notch:true},
 {re:/city place/,style:'deco',tint:0xd6cfc0,tiers:[.6,.82,.93]},
 {re:/skirvin/,style:'brick',tint:0x8c4636},
 {re:/colcord/,style:'stone',tint:0xcfb58c},
 {re:/continental/,style:'stone',tint:0xc9c0ae},
 {re:/corporate tower|101 park/,style:'glass',tint:0xf0f6fa}];
const bhash=(x,z)=>{ const s=Math.sin(x*12.9898+z*78.233)*43758.5453; return s-Math.floor(s); };
function addWalls(arr,ring,ya,yb,bayW,floorH,tint,sgn,noUV,vBand){ const n=ring.length/2; const pos=[],nor=[],uv=[],col=[],idx=[]; let d=0; const fnT=typeof yb==='function';
  for(let i=0;i<n;i++){ const j=(i+1)%n; const ax=ring[i*2],az=ring[i*2+1],bx=ring[j*2],bz=ring[j*2+1]; const L=Math.hypot(bx-ax,bz-az); if(L<.05)continue; const nx=(bz-az)/L*sgn*-1, nz=-(bx-ax)/L*sgn*-1; const b0=pos.length/3; const yA=fnT?yb(ax,az):yb, yB=fnT?yb(bx,bz):yb;
    pos.push(ax,ya,az,bx,ya,bz,bx,yB,bz,ax,yA,az); for(let k=0;k<4;k++){nor.push(-nz,0,nx); col.push(tint.r,tint.g,tint.b);} const u0=d/bayW,u1=(d+L)/bayW; const v0=vBand?0:ya/floorH; if(!noUV)uv.push(u0,v0,u1,v0,u1,vBand?1:yB/floorH,u0,vBand?1:yA/floorH); d+=L; idx.push(b0,b0+1,b0+2,b0,b0+2,b0+3); }
  if(!pos.length)return; const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3)); g.setAttribute('normal',new THREE.Float32BufferAttribute(nor,3)); if(!noUV)g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2)); g.setAttribute('color',new THREE.Float32BufferAttribute(col,3)); g.setIndex(idx); arr.push(g); }
function addRoof(arr,ring,y,r,gc,bc){ const n=ring.length/2; const contour=[]; for(let i=0;i<n;i++)contour.push(new THREE.Vector2(ring[i*2],ring[i*2+1])); const tris=THREE.ShapeUtils.triangulateShape(contour,[]); if(!tris.length)return; const rp=[],rn=[],rc=[],ri=[]; contour.forEach(v=>{ rp.push(v.x,typeof y==='function'?y(v.x,v.y):y,v.y); rn.push(0,1,0); rc.push(r,gc,bc); }); tris.forEach(t=>ri.push(t[0],t[2],t[1])); const g=new THREE.BufferGeometry(); g.setAttribute('position',new THREE.Float32BufferAttribute(rp,3)); g.setAttribute('normal',new THREE.Float32BufferAttribute(rn,3)); g.setAttribute('color',new THREE.Float32BufferAttribute(rc,3)); g.setIndex(ri); arr.push(g); }
function scaleRing(R,cx,cz,f){ const o=[]; for(let i=0;i<R.length;i+=2){ o.push(cx+(R[i]-cx)*f, cz+(R[i+1]-cz)*f); } return o; }
function addBox(arr,w,h,d,x,y,z,gray){ const bx=new THREE.BoxGeometry(w,h,d); bx.translate(x,y+h/2,z); const cc=new Float32Array(bx.attributes.position.count*3).fill(gray); bx.setAttribute('color',new THREE.BufferAttribute(cc,3)); bx.deleteAttribute('uv'); arr.push(bx); }
function pushBuilding(st,b){ let P=b.p.slice(); if(Math.abs(P[0]-P[P.length-2])<.05&&Math.abs(P[1]-P[P.length-1])<.05)P.length-=2; if(P.length<6)return;
  const n=P.length/2, O=polyOutset(P,.9);
  let top=-1e9, base=1e9; const ft=FTOP.get(b.id); if(ft!==undefined)top=ft; else if(MOCK)top=mockGroundY+Math.max(b.h||0,10+bhash(b.cx,b.cz*3)*70); else return;
  for(let i=0;i<n;i+=Math.max(1,Math.floor(n/6))){ const dx=O[i*2]-b.cx, dz=O[i*2+1]-b.cz, l=Math.hypot(dx,dz)||1; const g2=lowestGround(O[i*2]+dx/l*2.5,O[i*2+1]+dz/l*2.5); if(g2)base=Math.min(base,g2.point.y); }
  if(base>1e8)return; let H=Math.max(top-base,b.h||0,3.2); if(top-base<2)return; if(H>330)H=330; const y0=base-1.2, y1=base+H;
  let area2=0; for(let i=0;i<n;i++){const j=(i+1)%n; area2+=O[i*2]*O[j*2+1]-O[j*2]*O[i*2+1];} const sgn=area2>0?1:-1;
  const nm=(b.n||'').toLowerCase(), hv=bhash(b.cx,b.cz), hv2=bhash(b.cz,b.cx*1.7);
  const devon=H>=185||/devon tower/.test(nm); const deco=/first national|oklahoma tower|skirvin|colcord|braniff|journal record|montgomery|hotel/.test(nm); const modernN=/bok|bank of oklahoma|bancfirst|strata|city place|leadership|corporate tower|101 park|continental/.test(nm);
  const tall=H>=90||devon, mid=H>=32;
  const LM=LANDMARKS.find(l=>l.re.test(nm)); const style= LM&&!devon?LM.style: devon?'devon': deco&&H>25?'deco': tall? (modernN||hv<.62?'glass':'deco') : (mid? (hv<.45?'stone':(hv<.8?'brick':'glass')) : (b.k==='retail'||b.k==='commercial'? (hv<.5?'brick':'stone'):'brick'));
  const arr= style==='dark'?st.dark: style==='glass'||style==='devon'?(hv2<.35?st.dark:st.glass): style==='deco'||style==='stone'?st.stone:st.brick;
  const tint=new THREE.Color(LM&&LM.tint&&!devon?LM.tint:style==='glass'||style==='devon'?GLASSC[Math.floor(hv*7919)%GLASSC.length]: style==='deco'||style==='stone'?STONEC[Math.floor(hv*7919)%STONEC.length]:BRICK[Math.floor(hv*7919)%BRICK.length]);
  const isG=style==='glass'||style==='devon'||style==='dark'; const bayW=isG?6:8, floorH=isG?7.8:7.6; const cx=b.cx, cz=b.cz;
  const gb=Math.min(5.4,H*.4); const dim=new THREE.Color(0xdddddd);
  // ground-floor storefront band (not for glass towers' lobby: use dark band too)
  addWalls(st.store,O,y0,base+gb,8,1,new THREE.Color(0xffffff),sgn,false,true);
  const rg=.30+hv*.07;
  if(style==='deco'&&H>=48){ const TI=(LM&&LM.tiers)||[.62,.86,.93]; const t1=y0+(y1-y0)*TI[0], t2=y0+(y1-y0)*TI[1]; addWalls(arr,O,base+gb,t1,bayW,floorH,tint,sgn); const O2=scaleRing(O,cx,cz,.80); addRoof(st.roof,O,t1,rg+.06,rg+.06,rg+.07); addWalls(arr,O2,t1,t2,bayW,floorH,tint,sgn); addRoof(st.roof,O2,t2,rg+.06,rg+.06,rg+.07); const O3=scaleRing(O,cx,cz,.58); addWalls(arr,O3,t2,y1,bayW,floorH,tint,sgn); addRoof(st.roof,O3,y1,rg,rg,rg+.02); if(H>85)addBox(st.roof,1.2,12+H*.06,1.2,cx,y1,cz,.55);
    // cornice ledges at each tier
    addWalls(st.roof,scaleRing(O,cx,cz,1.02),t1-1,t1,1,1,new THREE.Color(0xcfc6b2),sgn,true); }
  else if(style==='devon'){ // Devon Tower: tall teal-blue glass prism, sheared crown rising to a tall glass blade
    let bi=0,bl=0; for(let i=0;i<n;i++){ const j2=(i+1)%n; const L=Math.hypot(O[j2*2]-O[i*2],O[j2*2+1]-O[i*2+1]); if(L>bl){bl=L;bi=i;} } const j3=(bi+1)%n; let ux=O[j3*2]-O[bi*2], uz=O[j3*2+1]-O[bi*2+1]; const ul=Math.hypot(ux,uz)||1; ux/=ul; uz/=ul; let ext=1; for(let i=0;i<n;i++){ ext=Math.max(ext,Math.abs((O[i*2]-cx)*ux+(O[i*2+1]-cz)*uz)); }
    const crown=H*.14, mainTop=y1-crown; const tv=new THREE.Color(0xd9f1f4);
    addWalls(arr,O,base+gb,mainTop,bayW,floorH,tv,sgn); const slope=(x,z)=>mainTop+crown*(.30+.70*(0.5+0.5*(((x-cx)*ux+(z-cz)*uz)/ext)));
    addWalls(arr,O,mainTop,slope,bayW,floorH,tv,sgn); addRoof(st.roof,O,slope,.56,.66,.70);
    const bw=ext*1.5, bd=2.0, bh=H*.10; const blade=new THREE.BoxGeometry(bw*.7,bh,bd); blade.rotateY(-Math.atan2(uz,ux)); blade.translate(cx+ux*ext*.25,y1+bh/2-.5,cz+uz*ext*.25); const cc=new Float32Array(blade.attributes.position.count*3).fill(.72); const cr=new Float32Array(blade.attributes.position.count*3); for(let k=0;k<cr.length;k+=3){cr[k]=.52;cr[k+1]=.70;cr[k+2]=.76;} blade.setAttribute('color',new THREE.BufferAttribute(cr,3)); blade.deleteAttribute('uv'); st.roof.push(blade); }
  else if(LM&&LM.notch&&H>=60){ const t1=y0+(y1-y0)*.93; addWalls(arr,O,base+gb,t1,bayW,floorH,tint,sgn); addRoof(st.roof,O,t1,rg,rg,rg+.02); const O2=scaleRing(O,cx,cz,.80); addWalls(st.roof,O2,t1,y1,1,1,new THREE.Color(0x5d6368),sgn,true); addRoof(st.roof,O2,y1,rg-.04,rg-.04,rg-.02); addWalls(st.roof,scaleRing(O,cx,cz,1.015),t1-.9,t1+.4,1,1,new THREE.Color(0x4d5256),sgn,true); }
  else if(style==='glass'&&H>=70){ const t1=y0+(y1-y0)*.92; addWalls(arr,O,base+gb,t1,bayW,floorH,tint,sgn); addRoof(st.roof,O,t1,rg,rg,rg+.02); const O2=scaleRing(O,cx,cz,.82); addWalls(st.roof,O2,t1,y1,1,1,new THREE.Color(0x6d7378),sgn,true); addRoof(st.roof,O2,y1,rg-.04,rg-.04,rg-.02); if(H>130){ const sp=new THREE.CylinderGeometry(.18,.5,H*.12,6); sp.translate(cx,y1+H*.06,cz); const c2=new Float32Array(sp.attributes.position.count*3).fill(.7); sp.setAttribute('color',new THREE.BufferAttribute(c2,3)); sp.deleteAttribute('uv'); st.roof.push(sp);} }
  else { addWalls(arr,O,base+gb,y1,bayW,floorH,tint,sgn); const R2=polyOutset(P,1.25); addWalls(st.roof,R2,y1-.9,y1+.5,1,1,new THREE.Color(isG?0x7a8086:0xcfc4b0),sgn,true); addRoof(st.roof,R2,y1+.5,rg,rg+.01,rg+.03);
    if(H>9&&!isG){ addBox(st.roof,3+H%3,1.6,2.5+H%2,cx,y1+.5,cz,.28); } if(mid){ addBox(st.roof,2.4,2.2,2.4,cx+3,y1+.5,cz-2,.33); } }
}
const bldCells=new Map(); let bldT=0;
function bldStep(dt){ if(!bldOn||!BLD.length||!S.ready||(!tiles&&!MOCK))return; bldT-=dt; const t0=performance.now();
  if(bldT<=0){ bldT=1.0; const cx=Math.floor(S.pos.x/BC), cz=Math.floor(S.pos.z/BC); for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++){ const k=(cx+i)+','+(cz+j); if(bldCells.has(k))continue; const list=bcell.get(k); const st={list:list?list.slice():[],ms:[],ci:cx+i,cj:cz+j,i:0,brick:[],glass:[],dark:[],stone:[],store:[],roof:[],done:false,k}; bldCells.set(k,st); } }
  for(const st of bldCells.values()){ if(st.done)continue; const cd=Math.hypot((+st.k.split(',')[0]+.5)*BC-S.pos.x,(+st.k.split(',')[1]+.5)*BC-S.pos.z); if(cd>460)continue;
    while(st.i<st.list.length&&performance.now()-t0<3.5){ const b=st.list[st.i++]; try{ pushBuilding(st,b);}catch(e){ if(!window.__bw){window.__bw=1;console.warn("bld err",e.message,e.stack.slice(0,300));} } }
    if(st.i>=st.list.length){ st.done=true; const mk=(arr,mat)=>{ if(!arr.length)return; const g=mergeGeometries(arr,false); if(!g)return; const m=new THREE.Mesh(g,mat); m.frustumCulled=true; bldGroup.add(m); st.ms.push(m); }; mk(st.brick,wallMats.brick); mk(st.glass,wallMats.glass); mk(st.dark,wallMats.dark); mk(st.stone,wallMats.stone); mk(st.store,wallMats.store); mk(st.roof,wallMats.roof); }
    if(performance.now()-t0>=3.5)break; }
  { const cx=Math.floor(S.pos.x/BC), cz=Math.floor(S.pos.z/BC); let all=true; for(let i=-2;i<=2&&all;i++)for(let j=-2;j<=2;j++){ const st=bldCells.get((cx+i)+','+(cz+j)); if(!st||!st.done){all=false;break;} }
    if(all&&(cx!==bldBoxC[0]||cz!==bldBoxC[1])){ bldBoxC=[cx,cz]; for(const st of bldCells.values()){ const v=Math.abs(st.ci-cx)<=2&&Math.abs(st.cj-cz)<=2; for(const m of st.ms)m.visible=v; } if(cutUref&&cutUref.uBox)cutUref.uBox.value.set((cx-2)*BC,(cz-2)*BC,(cx+3)*BC,(cz+3)*BC); } } }
let bldBoxC=[1e9,1e9];
addEventListener('keydown',e=>{ if(e.code==='KeyB'){ bldOn=!bldOn; bldGroup.visible=bldOn; } });

/* ---------- state ---------- */
let assist=true;
const S={pos:new THREE.Vector3(),yaw:0,v:0,steer:0,ready:false,spot:'1',lookY:0,gy:0,up:new THREE.Vector3(0,1,0)};
const keys={}; addEventListener('keydown',e=>{keys[e.code]=true; if(SPOTS[e.key]&&S.ready)teleport(e.key); if(e.code==='KeyR'){assist=!assist;const el=document.querySelector('#asst');if(el)el.textContent='Road assist: '+(assist?'on':'off')+' (R)';} if(e.code==='KeyH')document.body.classList.toggle('clean'); if(['Space','ArrowUp','ArrowDown'].includes(e.code))e.preventDefault();}); addEventListener('keyup',e=>keys[e.code]=false);
function teleport(k){ const sp=SPOTS[k]; S.spot=k; S.ready=false; S.v=0; $('#load').style.display='flex'; $('#loadtxt').textContent='Loading '+sp.n+'…';
  let w=MOCK?new THREE.Vector3((k-1)*20,0,0):worldFromLatLon(sp.lat,sp.lon,0); let yaw=(sp.yaw||0); const nr=!MOCK&&roadsReady?nearestRoad(w.x,w.z,400):null; if(nr){w=new THREE.Vector3(nr.x,0,nr.z); yaw=Math.atan2(nr.dx,-nr.dz);} S.target=w; S.yaw=yaw; S.pos.set(w.x,mockGroundY+(MOCK?0:360),w.z); camera.position.set(w.x,500,w.z+250); camera.lookAt(w.x,mockGroundY,w.z); S.tries=0; }
function tryPlace(){ if(S.ready||!S.target)return; S.tries++; if(!MOCK&&tiles){const st=tiles.stats; if(S.tries<90||st.downloading>0||st.parsing>0||st.visible<30){ if(S.tries>1500)$('#loadtxt').textContent='Still loading tiles… check your connection or key.'; return; }} refreshMeshes(); const g=lowestGround(S.target.x,S.target.z);
  if(g){ S.pos.set(S.target.x,g.point.y+0.35,S.target.z); S.gy=S.pos.y; S.ready=true; $('#load').style.display='none'; camTo(true); $('#spot').textContent=SPOTS[S.spot].n; }
  else if(S.tries>600){ $('#loadtxt').textContent='Still loading tiles… check your connection or key.'; } }
const fwdV=new THREE.Vector3(), tmp=new THREE.Vector3();
function fwdOf(yaw,out){return out.set(Math.sin(yaw),0,-Math.cos(yaw));}
function camTo(snap){ fwdOf(S.yaw,fwdV); const sp=Math.abs(S.v); const want=tmp.copy(S.pos).addScaledVector(fwdV,-11-sp*.2); want.y=S.pos.y+4.6+sp*.05;
  if(snap)camera.position.copy(want); else camera.position.lerp(want,1-Math.pow(.004,1/60));
  const look=S.pos.clone().addScaledVector(fwdV,8+sp*.15); look.y=S.pos.y+1.3; camera.lookAt(look);
  const g=groundAt(camera.position.x,camera.position.y+2,camera.position.z,12); if(g&&camera.position.y<g.point.y+1.6)camera.position.y=g.point.y+1.6;
  const fov=64+Math.min(16,sp*.4); if(Math.abs(camera.fov-fov)>.1){camera.fov=fov;camera.updateProjectionMatrix();} }
let last=performance.now(), gTimer=0;
function step(dt){ if(!S.ready)return;
  const acc=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0), str=(keys.KeyD||keys.ArrowRight?1:0)-(keys.KeyA||keys.ArrowLeft?1:0), brake=keys.Space;
  const maxV=keys.ShiftLeft||keys.ShiftRight?44:30;
  if(acc>0)S.v+= (S.v<maxV? (10-S.v*.18):0)*dt; else if(acc<0)S.v-= (S.v>0?16:6)*dt; else S.v-=Math.sign(S.v)*Math.min(Math.abs(S.v),2.2*dt);
  if(brake)S.v-=Math.sign(S.v)*Math.min(Math.abs(S.v),24*dt); S.v=Math.max(-8,Math.min(S.v,maxV+4)); S.v-=S.v*Math.abs(S.v)*0.0009*dt;
  const target=str*0.55/(1+Math.abs(S.v)*.07); S.steer+=(target-S.steer)*Math.min(1,dt*7);
  S.yaw+= (S.v/2.7)*Math.tan(S.steer)*dt;
  fwdOf(S.yaw,fwdV); const move=S.v*dt; const opx=S.pos.x,opz=S.pos.z;
  S.pos.x+=fwdV.x*move; S.pos.z+=fwdV.z*move;
  if(assist&&roadsReady&&Math.abs(S.v)>2){ const nr=nearestRoad(S.pos.x,S.pos.z,16); if(nr&&nr.d<16){ const k=Math.min(1,dt*1.6), pull=Math.min(nr.d,(nr.d>(WID[nr.c]||8)/2+2?9:2.2)*dt)*(nr.d>0.4?1:0); if(nr.d>0){S.pos.x+=(nr.x-S.pos.x)/nr.d*pull;S.pos.z+=(nr.z-S.pos.z)/nr.d*pull;}
      let rd=Math.atan2(nr.dx,-nr.dz); let df=((rd-S.yaw+Math.PI)%(2*Math.PI)+2*Math.PI)%(2*Math.PI)-Math.PI; if(df>Math.PI/2)df-=Math.PI; else if(df<-Math.PI/2)df+=Math.PI; if(Math.abs(df)<0.6&&!(keys.KeyA||keys.KeyD||keys.ArrowLeft||keys.ArrowRight))S.yaw+=df*0.9*dt; } }
  if(carHit(S.pos.x,S.pos.z,S.yaw)){ if(!carHit(S.pos.x,opz,S.yaw)){S.pos.z=opz;} else if(!carHit(opx,S.pos.z,S.yaw)){S.pos.x=opx;} else {S.pos.x=opx;S.pos.z=opz;} S.v*=0.5; }
  gTimer+=dt; if(gTimer>0.03){ gTimer=0;
    const rg=roadGround(S.pos.x,S.gy+2.5,S.pos.z); let g=rg;
    if(!g){ g=groundAt(S.pos.x,S.gy+1.4,S.pos.z,6); if(!g)g=groundAt(S.pos.x,S.gy+7,S.pos.z,30); }
    if(g&&!rg&&g.face){ const n0=g.face.normal.clone().transformDirection(g.object.matrixWorld); if(n0.y<0.72)g=null; }
    if(g){ let ny=g.point.y+0.02+0; const dyMax=14*0.03; ny=Math.max(S.gy-0.9,Math.min(S.gy+(rg?Math.max(dyMax,0.6):0.2),ny)); S.gy=THREE.MathUtils.lerp(S.gy,ny,.4); if(g.face){const n=g.face.normal.clone().transformDirection(g.object.matrixWorld); if(n.y>.8)S.up.lerp(n.normalize(),.1).normalize(); else S.up.lerp(new THREE.Vector3(0,1,0),.1).normalize();} }
    else { S.gy-=12*0.03; const lg=lowestGround(S.pos.x,S.pos.z); if(lg&&S.gy<lg.point.y)S.gy=lg.point.y; } }
  queueChunks(); pumpRoads(); updateCut(dt); propsStep(dt); aiStep(dt); bldStep(dt);
  S.pos.y=S.gy;
  floorCatch.position.set(S.pos.x,S.gy-1.6,S.pos.z);
  const x=new THREE.Vector3().crossVectors(S.up,fwdV).normalize(), z=new THREE.Vector3().crossVectors(x,S.up).normalize();
  const m=new THREE.Matrix4().makeBasis(x,S.up,z); car.quaternion.setFromRotationMatrix(m); car.position.copy(S.pos);
  blob.position.copy(S.pos).addScaledVector(S.up,.06); blob.quaternion.copy(car.quaternion); blob.rotateX(-Math.PI/2);
  $('#spd').textContent=Math.round(Math.abs(S.v)*2.237); }
const raf=f=>{let d=false;const id=requestAnimationFrame(t=>{if(!d){d=true;f(t);}});setTimeout(()=>{if(!d){d=true;cancelAnimationFrame(id);f(performance.now());}},120);};
function frame1(t){ raf(frame1); const dt=Math.min(.05,(t-last)/1000); last=t;
  if(tiles){ camera.updateMatrixWorld(); tiles.update(); }
  if(!S.ready)tryPlace(); else { step(dt); camTo(false); }
  renderer.render(scene,camera);
  if(tiles&&((t|0)%30===0)){ const a=[]; tiles.getAttributions(a); const s=a.filter(x=>x.type==='string').map(x=>x.value).join(' · '); if(s)$('#attr').textContent='Google · '+s; } }

/* ---------- boot ---------- */
function start(){
  $('#gate').style.display='none'; $('#load').style.display='flex';
  if(MOCK){ setupMock(); } else { setupTiles(); }
  roadsP.then(()=>{teleport('1');});  raf(frame1);
}
$('#go').addEventListener('click',()=>{ const v=$('#key').value.trim(); if(!v)return; KEY=v; try{localStorage.setItem('gkey',v);}catch(e){} start(); });
$('#key').addEventListener('keydown',e=>{if(e.key==='Enter')$('#go').click();});
$('#clear').addEventListener('click',()=>{try{localStorage.removeItem('gkey');}catch(e){} location.href=location.pathname;});
if(MOCK||KEY) start(); else $('#gate').style.display='flex';
window.__pr={S,keys,teleport,camera,scene,THREE,get tiles(){return tiles},renderer,get BLD(){return BLD},FTOP,FBASE,groundAt,lowestGround,get gm(){return groundMeshes}};
