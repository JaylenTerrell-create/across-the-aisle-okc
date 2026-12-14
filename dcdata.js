/* Washington, D.C. map data loader. Fetches OpenStreetMap data (ODbL, openstreetmap.org/copyright)
   from public Overpass servers in the visitor's browser, converts it to the same schema the Oklahoma City
   build uses, and caches the result in IndexedDB. */
(function(){
'use strict';
var LAT0=38.8915,LON0=-77.02822;               /* local origin: x east, z south, metres */
var BBOX={s:38.8725,n:38.9200,w:-77.0505,e:-77.0020};
var VER='dc-v1';
var ENDPOINTS=['https://overpass-api.de/api/interpreter','https://overpass.private.coffee/api/interpreter','https://overpass.kumi.systems/api/interpreter','https://maps.mail.ru/osm/tools/overpass/api/interpreter','https://overpass.openstreetmap.fr/api/interpreter'];
var KX=111320*Math.cos(LAT0*Math.PI/180),KZ=110574;
function proj(lat,lon){return [Math.round((lon-LON0)*KX*10)/10,Math.round(-(lat-LAT0)*KZ*10)/10];}

/* ---------- UI ---------- */
var ov=null;
function ui(msg,sub,err,retry){
  if(!ov){ov=document.createElement('div');ov.style.cssText='position:fixed;inset:0;z-index:99999;background:#070a14;color:#f4f1ea;display:flex;flex-direction:column;align-items:center;justify-content:center;font:600 18px/1.5 system-ui,sans-serif;text-align:center;padding:24px';document.body.appendChild(ov);}
  ov.innerHTML='';var h=document.createElement('div');h.textContent=msg;h.style.cssText='font-size:22px;margin-bottom:8px;color:'+(err?'#ff8a7a':'#f4b942');ov.appendChild(h);
  if(sub){var s=document.createElement('div');s.textContent=sub;s.style.cssText='font-weight:400;font-size:15px;max-width:560px;opacity:.85';ov.appendChild(s);}
  if(!err){var bar=document.createElement('div');bar.style.cssText='margin-top:18px;width:260px;height:6px;border-radius:3px;background:#222a44;overflow:hidden';var f=document.createElement('div');f.style.cssText='height:100%;width:'+Math.round((ui.p||0)*100)+'%;background:#f4b942;transition:width .3s';bar.appendChild(f);ov.appendChild(bar);}
  if(err){var b=document.createElement('button');b.textContent='Try again';b.style.cssText='margin-top:18px;padding:10px 22px;font:700 16px system-ui;border-radius:10px;border:0;background:#f4b942;color:#111;cursor:pointer';b.onclick=retry;ov.appendChild(b);
    var a=document.createElement('a');a.href=location.pathname;a.textContent='Back to Oklahoma City';a.style.cssText='margin-top:14px;color:#9db4ff;font-weight:400';ov.appendChild(a);}
}
function uiDone(){if(ov){ov.remove();ov=null;}}

/* ---------- IndexedDB cache ---------- */
function idb(){return new Promise(function(res,rej){try{var q=indexedDB.open('okc-city-cache',1);q.onupgradeneeded=function(){q.result.createObjectStore('d');};q.onsuccess=function(){res(q.result);};q.onerror=function(){rej(q.error);};}catch(e){rej(e);}});}
function cget(key){return idb().then(function(db){return new Promise(function(res){var r=db.transaction('d').objectStore('d').get(key||VER);r.onsuccess=function(){res(r.result||null);};r.onerror=function(){res(null);};});}).catch(function(){return null;});}
function cput(v,key){return idb().then(function(db){return new Promise(function(res){var t=db.transaction('d','readwrite');t.objectStore('d').put(v,key||VER);t.oncomplete=function(){res();};t.onerror=function(){res();};});}).catch(function(){});}

/* ---------- fetch ---------- */
function tiles(){var out=[],nx=3,ny=4,dx=(BBOX.e-BBOX.w)/nx,dy=(BBOX.n-BBOX.s)/ny;for(var j=0;j<ny;j++)for(var i=0;i<nx;i++)out.push([BBOX.s+j*dy,BBOX.w+i*dx,BBOX.s+(j+1)*dy,BBOX.w+(i+1)*dx]);return out;}
function query(t){var b='('+t.map(function(v){return v.toFixed(5);}).join(',')+')';
  return '[out:json][timeout:90];('+
   'way["building"]'+b+';way["highway"]'+b+';way["waterway"]'+b+';way["natural"~"water|wood|scrub|grassland"]'+b+';'+
   'way["leisure"~"park|garden|pitch|playground|recreation_ground|golf_course|common"]'+b+';way["landuse"~"grass|recreation_ground|cemetery|meadow|forest|village_green|basin"]'+b+';'+
   'way["amenity"="parking"]'+b+';way["railway"="rail"]'+b+';'+
   'relation["natural"="water"]'+b+';relation["leisure"~"park|garden"]'+b+';relation["building"]'+b+';relation["landuse"~"grass|recreation_ground"]'+b+';'+
   ');out geom;';}
function post(url,q){
  var ctl=new AbortController(),to=setTimeout(function(){ctl.abort();},120000);
  return fetch(url,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:'data='+encodeURIComponent(q),signal:ctl.signal}).then(function(r){clearTimeout(to);
    return r.text().then(function(t){
      var j=null;try{j=JSON.parse(t);}catch(e){}
      if(!j){var m=t.replace(/<[^>]*>/g,' ').replace(/\s+/g,' ').trim().slice(0,140);throw new Error((r.ok?'':'HTTP '+r.status+' ')+(m||'non-JSON reply'));}
      if(!r.ok)throw new Error('HTTP '+r.status);
      if(!j.elements)throw new Error(String(j.remark||'no elements in reply').slice(0,140));
      if(!j.elements.length&&j.remark)throw new Error(String(j.remark).slice(0,140));
      return j;});});
}
function host(u){return u.replace(/^https:\/\//,'').split('/')[0];}
var LASTERR=[];
function wait(ms){return new Promise(function(r){setTimeout(r,ms);});}
function fetchTile(t,k){var q=query(t),n=0,max=ENDPOINTS.length*2;
  function next(){if(n>=max)return Promise.reject(new Error(LASTERR.slice(-3).join(' | ')||'All map servers failed'));var u=ENDPOINTS[(n+k)%ENDPOINTS.length];n++;
    return post(u,q).catch(function(e){var m=host(u)+': '+(e&&e.name==='AbortError'?'timed out':(e&&e.message||'failed'));if(/Failed to fetch|NetworkError|Load failed/i.test(m))m=host(u)+': blocked or unreachable';LASTERR.push(m);var slow=/rate|too many|timed out|dispatcher|busy|429|504|runtime error/i.test(m);return wait(slow?(n>ENDPOINTS.length?12000:2500):600).then(next);});}
  return next();}

/* ---------- convert ---------- */
var RC={motorway:'motorway',motorway_link:'motorway_link',trunk:'trunk',trunk_link:'motorway_link',primary:'primary',primary_link:'primary',secondary:'secondary',secondary_link:'secondary',tertiary:'tertiary',tertiary_link:'tertiary',residential:'residential',unclassified:'unclassified',living_street:'living_street',service:'service',footway:'footway',pedestrian:'pedestrian',cycleway:'cycleway',path:'path',steps:'footway'};
var RW={motorway:13,motorway_link:8,trunk:13,primary:11,secondary:10,tertiary:8,residential:7,unclassified:7,living_street:6,service:4.5,footway:2,pedestrian:3,cycleway:2,path:1.6};
function num(s){if(s==null)return 0;var m=String(s).match(/[\d.]+/);if(!m)return 0;var v=parseFloat(m[0]);if(/ft|'/.test(s))v*=0.3048;return v;}
function flat(geom){var p=[],lx=null,lz=null;for(var i=0;i<geom.length;i++){var q=proj(geom[i].lat,geom[i].lon);if(lx===q[0]&&lz===q[1])continue;p.push(q[0],q[1]);lx=q[0];lz=q[1];}return p;}
function closeRing(p){if(p.length>=6&&p[0]===p[p.length-2]&&p[1]===p[p.length-1])p=p.slice(0,-2);return p;}
function area(p){var a=0;for(var i=0,j=p.length-2;i<p.length;j=i,i+=2)a+=p[j]*p[i+1]-p[i]*p[j+1];return Math.abs(a)/2;}
function hash(p){var h=0;for(var i=0;i<Math.min(p.length,8);i++)h=(h*31+Math.floor(p[i]*10))|0;return Math.abs(h);}
function estH(k,a,p,t){var ar=area(p),r=(hash(p)%100)/100;
  if(/^(house|detached|semidetached_house|terrace|bungalow|residential|duplex)$/.test(k))return 9+Math.round(r*3);
  if(/^(roof|shed|carport|kiosk|hut|cabin|greenhouse|gazebo|pavilion|stable)$/.test(k))return 4;
  if(/^(garage|garages)$/.test(k))return 5;
  if(/^(parking)$/.test(k))return 12;
  if(/^(apartments|dormitory)$/.test(k))return ar<400?14+Math.round(r*6):22+Math.round(r*12);
  if(/^(church|cathedral|chapel|synagogue|mosque|temple)$/.test(k))return 16;
  if(/^(school|university|college|kindergarten)$/.test(k))return 14;
  if(/^(hospital)$/.test(k))return 24;
  if(/^(hotel)$/.test(k))return 28+Math.round(r*8);
  if(/^(industrial|warehouse|service|retail|supermarket)$/.test(k))return ar<1500?8:10;
  if(/^(government|civic|public|museum|train_station|stadium)$/.test(k)||t==='museum'||t==='attraction')return 22;
  if(ar<120)return 7;if(ar<350)return 11;if(ar<1200)return 17+Math.round(r*4);if(ar<4000)return 26+Math.round(r*6);return 32+Math.round(r*6);}
function rings(members){var ways=[];members.forEach(function(m){if(m.type==='way'&&m.geometry&&m.role!=='inner')ways.push(m.geometry.slice());});
  var out=[];function same(a,b){return a.lat===b.lat&&a.lon===b.lon;}
  while(ways.length){var cur=ways.pop();var guard=0;
    while(!same(cur[0],cur[cur.length-1])&&guard++<500){var found=false;
      for(var i=0;i<ways.length;i++){var w=ways[i];
        if(same(cur[cur.length-1],w[0])){cur=cur.concat(w.slice(1));ways.splice(i,1);found=true;break;}
        if(same(cur[cur.length-1],w[w.length-1])){cur=cur.concat(w.slice().reverse().slice(1));ways.splice(i,1);found=true;break;}}
      if(!found)break;}
    if(cur.length>=4&&same(cur[0],cur[cur.length-1]))out.push(cur);}
  return out;}

function convert(elements){
  var D={o:[LAT0,LON0],b:[],r:[],g:[],wp:[],wl:[],rail:[],pk:[]},seen={};
  function addPoly(tags,geom){
    var p=closeRing(flat(geom));if(p.length<6)return;
    if(tags.building&&tags.building!=='no'){
      if(area(p)<14)return;var k=tags.building,h=num(tags.height),lv=num(tags['building:levels']),e=0;
      if(!h&&lv)h=Math.round(lv*3.6*10)/10;
      if(!h){h=estH(k,tags.amenity||'',p,tags.tourism||'');e=1;}
      if(h>60&&!tags.height&&!lv)h=60;
      var b={p:p,h:h,e:e,k:k,n:tags.name||'',a:tags.amenity||'',t:tags.tourism||''};
      if(lv)b.lv=lv;if(tags['building:material'])b.mt=tags['building:material'];if(tags['building:colour'])b.cl=tags['building:colour'];if(tags['roof:shape'])b.rs=tags['roof:shape'];
      if(tags.shop)b.s=tags.shop;if(tags.operator)b.op=tags.operator;if(tags.website)b.wb=tags.website;
      if(tags.office==='government'||tags.operator&&/government|federal|department|united states/i.test(tags.operator))b.o='government';
      D.b.push(b);return;}
    if(tags.natural==='water'||tags.waterway==='riverbank'||tags.landuse==='basin'||tags.water){D.wp.push(p);return;}
    if(tags.amenity==='parking'){D.pk.push(p);return;}
    if(tags.leisure||tags.landuse||tags.natural){var g={p:p,n:tags.name||''};if(tags.leisure==='pitch')g.l=tags.sport==='baseball'?'stadium':'pitch';D.g.push(g);}
  }
  elements.forEach(function(el){
    var id=el.type+el.id;if(seen[id])return;seen[id]=1;var t=el.tags||{};
    if(el.type==='way'&&el.geometry){
      if(t.highway){
        var c=RC[t.highway];if(!c)return;if(t.tunnel&&t.tunnel!=='no'&&t.tunnel!=='building_passage')return;if(t.area==='yes')return;
        if((t.highway==='footway'||t.highway==='steps')&&(t.footway==='sidewalk'||t.footway==='crossing'||t.footway==='traffic_island'))return;
        if(c==='service'&&/parking_aisle|driveway|drive-through/.test(t.service||''))return;
        if(t.access==='private'&&c==='service')return;
        var p=flat(el.geometry);if(p.length<4)return;
        var ow=(t.oneway==='yes'||t.oneway==='true'||t.oneway==='1'||t.junction==='roundabout'||c==='motorway'||c==='motorway_link')?1:0;
        if(t.oneway==='-1'){var q=[];for(var i=p.length-2;i>=0;i-=2)q.push(p[i],p[i+1]);p=q;ow=1;}
        var w=RW[c]||7,ln=parseInt(t.lanes,10);if(ln>=4&&c!=='motorway'&&c!=='motorway_link')w=Math.min(17,Math.max(w,ln*3.1));
        var r={c:c,w:w,p:p};if(t.name)r.n=t.name;if(ow)r.ow=1;if(t.bridge&&t.bridge!=='no')r.br=1;D.r.push(r);return;}
      if(t.railway==='rail'){if(t.tunnel&&t.tunnel!=='no')return;var rp=flat(el.geometry);if(rp.length>=4)D.rail.push(rp);return;}
      if(t.waterway){if(t.waterway==='riverbank')return addPoly(t,el.geometry);if(/^(stream|canal|river)$/.test(t.waterway)&&!(t.tunnel&&t.tunnel!=='no')){var wp=flat(el.geometry);if(wp.length>=4)D.wl.push({n:t.name||'',p:wp});}return;}
      var gm=el.geometry;if(gm.length<4)return;addPoly(t,gm);return;}
    if(el.type==='relation'&&el.members){var rs=rings(el.members);rs.forEach(function(g){addPoly(t,g);});}
  });
  return D;}

function loadDC(){
  return fetch('dc-data.json').then(function(r){return r.ok?r.json():null;}).catch(function(){return null;}).then(function(S){if(S&&S.r&&S.r.length>200)return S;return cget();}).then(function(c){
    if(c&&c.r&&c.r.length>200){return c;}
    function run(){
      var T=tiles(),all=[],i=0,fails=0,lastE=null;LASTERR=[];window.__dcPartial=false;ui.p=0;ui('Loading Washington, D.C.','First load downloads real OpenStreetMap streets and buildings. This takes a minute, then it is saved on this device.');
      function step(){
        if(i>=T.length){ui('Building the city...','Converting '+all.length.toLocaleString()+' map features');ui.p=.95;
          return new Promise(function(res,rej){setTimeout(function(){try{window.__dcPartial=fails>0;var D=convert(all);if(D.r.length<100)throw new Error('The map servers returned too little data');res(D);}catch(e){rej(e);}},30);});}
        return (cget('tile-'+VER+'-'+i).then(function(c){if(c)return {elements:c};return wait(i?1200:0).then(function(){return fetchTile(T[i],i);}).then(function(j){cput(j.elements,'tile-'+VER+'-'+i);return j;});})).then(function(j){all=all.concat(j.elements);i++;ui.p=i/(T.length+1);ui('Loading Washington, D.C.','Map tile '+i+' of '+T.length+' ('+all.length.toLocaleString()+' features)');return step();},function(e){fails++;lastE=e;i++;if(fails>Math.floor(T.length/4))return Promise.reject(e);return step();});}
      return step();}
    function attempt(){return run().then(function(D){if(!window.__dcPartial)cput(D);return D;},function(e){return new Promise(function(res){ui('Could not load Washington, D.C.',String(e&&e.message||e)+'. The public map servers may be busy or blocked on this network.',true,function(){res(attempt());});});});}
    return attempt();
  }).then(function(D){uiDone();return D;});
}
window.__loadDC=loadDC;window.__dcConvert=convert;window.__dcProj=proj;window.__dcOrigin=[LAT0,LON0];
})();
