// All symbols are drawn locally. The route supplies homes, farm plots,
// vegetation density and bridge locations. Symbol sizes are in screen pixels.
const tau = Math.PI * 2;
const clamp = (x,lo,hi) => Math.max(lo,Math.min(hi,x));
function noise(seed) {
  const v = Math.sin(seed*13.729 + 71.36)*45923.718;
  return v-Math.floor(v);
}

export function groupPlots(plots,line,gap) {
  const a=line[0], b=line.at(-1), unit=(b.x-a.x)/(b.s-a.s);
  const groups=[];
  for (const p of plots) {
    if (p.s<a.s || p.s>b.s) continue;
    const prev=groups.at(-1);
    if (!prev || (p.s-prev.first.s)*unit >= gap)
      groups.push({first:p, sites:[p]});
    else prev.sites.push(p);
  }
  // Centre each symbol on a real plot within that cluster.
  return groups.map(({sites})=>({
    plot:sites[Math.floor(sites.length*(.22+.56*noise(sites[0].seed)))],
    count:sites.length
  }));
}

function poly(c,fill,points) {
  c.fillStyle=fill;
  c.beginPath();
  for (let i=0;i<points.length;i+=2)c.lineTo(points[i],points[i+1]);
  c.closePath(); c.fill();
}
function oval(c,color,x,y,w,h) {
  c.fillStyle=color;
  c.beginPath(); c.ellipse(x,y,w,h,0,0,tau); c.fill();
}
function pine(c,x,y,size) {
  c.save(); c.translate(x,y); c.scale(size,size);
  oval(c,'#294e3b3d',3,1,6.5,2.3);
  c.fillStyle='#594b33'; c.fillRect(-.85,-5,1.7,5);
  poly(c,'#235747',[-6,-3,-3.7,-8,-5,-8,0,-19,5,-8,3.7,-8,6,-3,0,-1]);
  poly(c,'#43845b',[-6,-3,-3.7,-8,-5,-8,0,-19,.6,-10,0,-1]);
  poly(c,'#72a660',[-5,-8,0,-19,-1,-9]);
  c.restore();
}
function cottage(c,x,y,size,style) {
  const roofs=[['#db7241','#964432'],['#758b94','#40566a'],['#c94d39','#8c3b30'],['#d49351','#985c40']];
  const [tile,eave]=roofs[style % 4];
  c.save();c.translate(x,y);c.scale(size,size);
  oval(c,'#31402e3d',3,2,15,4);
  poly(c,'#bcad89',[-11,-8,1,-5,1,4,-11,1]);
  poly(c,'#ffedc7',[1,-5,7,-13,12,-8,12,1,1,4]);
  poly(c,eave,[-13,-8,-6,-17,7,-14,14,-8,12,-7,7,-11,1,-4,-13,-7]);
  poly(c,tile,[-13,-8,-6,-17,7,-14,1,-5]);
  poly(c,'#fbd59a',[-6,-17,7,-14,6,-13,-7,-16]);
  c.fillStyle='#76554c'; c.fillRect(-5,-17,2.5,5);
  c.fillStyle='#f4d5a1';c.fillRect(-5.5,-18,3.5,1.5);
  c.fillStyle='#454e51';c.fillRect(5,-4,3,6.4);
  c.fillRect(-8,-4.5,2.6,3.2);c.fillRect(-3,-3,2.6,3.2);
  c.fillStyle='#fff2ae';c.fillRect(-7.7,-4,1.4,2.2);c.fillRect(-2.7,-2.5,1.4,2.2);
  c.restore();
}
function field(c,x,y,scale,kind) {
  c.save();c.translate(x,y);c.scale(scale,scale);c.transform(1,-.13,.42,.64,0,0);
  c.fillStyle='#789d55';c.fillRect(-20,-14,40,28);
  c.fillStyle='#c2cf72';c.fillRect(-19,-13,38,26);
  for(let j=-16;j<=16;j+=5){
    if(kind==='orchard'){
      for(let k=-9;k<=10;k+=6)oval(c,'#60914b',j,k,1.9,2.4);
    }else{
      c.fillStyle='#82a553';c.fillRect(j,-11,2,22);
    }
  }
  c.restore();
}

function sail(c,x,y,scale) {
  c.save();c.translate(x,y);c.scale(scale,scale);
  oval(c,'#327a9d66',0,2,13,2);
  oval(c,'#d8f5f7bb',-12,0,8,.8);
  poly(c,'#475963',[-10,-2,11,-2,7,2,-6,2]);
  poly(c,'#fff6e0',[-9,-4,-1,-21,-1,-4]);
  poly(c,'#fffdf2', [1,-4,1,-19,9,-4]);
  poly(c,'#e7845d',[1,-8,7,-8,9,-4,1,-4]);
  c.restore();
}

export function landscape(c,route,line,place,w,h) {
  const a=line[0], b=line.at(-1), span=b.s-a.s;
  const size=clamp(Math.min(h/335,w/620),.66,1.12);
  const scale=size*(span<3200?1.24:.88);
  const station=x=>a.s+(x-a.x)/(b.x-a.x)*span;
  const edge=p=>p.y-clamp(p.offset*.75+Math.min(42,h*.10),h*.11,h*.245);
  const shore=new Path2D();
  shore.moveTo(-96,edge(a));
  for(const p of line)shore.lineTo(p.x,edge(p));
  shore.lineTo(w+96,edge(b));
  shore.lineTo(w+96,-96);shore.lineTo(-96,-96);shore.closePath();
  const ground=c.createLinearGradient(0,h*.3,0,h);
  ground.addColorStop(0,'#d2dda0');ground.addColorStop(.46,'#b6d598');ground.addColorStop(1,'#88b588');
  c.fillStyle=ground;c.fillRect(0,0,w,h);
  // Broad contours follow the inland hills, leaving a clear strip for labels.
  for(let i=0;i<10;i++){
    c.beginPath();
    for(let x=-5;x<=w+5;x+=5){
      const u=x/w;
      c.lineTo(x,h*(.59+i*.059+.054*Math.sin(9*u+i*.38)+.022*Math.sin(u*23+i*.27)));
    }
    c.lineTo(w+5,h+4);c.lineTo(-5,h+4);c.closePath();
    c.fillStyle=i%2?'#608e5f1a':'#f3f5c51f';c.fill();
    c.strokeStyle='#f7f6c447';c.lineWidth=1;c.stroke();
  }
  // Show the five crossings at the bridge stations on the real road.
  for(const bridge of route.bridges) {
    if(bridge.s<a.s || bridge.s>b.s)continue;
    const [x,y]=place(bridge.s);
    const bend=(noise(bridge.s)-.5)*45*size;
    const valley=c.createLinearGradient(0,y-28*size,0,y+30*size);
    valley.addColorStop(0,'#659e7300');valley.addColorStop(.5,'#39765687');valley.addColorStop(1,'#659e7300');
    c.beginPath();c.moveTo(x+bend,y-h*.30);
    c.bezierCurveTo(x+bend*2,y-36,x-6,y-17,x,y);
    c.bezierCurveTo(x+9,y+24,x+bend,y+31,x+bend,y+h*.16);
    c.strokeStyle=valley;c.lineWidth=6*size;c.stroke();
  }
  c.strokeStyle='#f5e6af';c.lineWidth=10*size;c.stroke(shore);
  const sea=c.createLinearGradient(0,0,0,h*.6);
  sea.addColorStop(0,'#479cc5');sea.addColorStop(.52,'#65bdd9');sea.addColorStop(1,'#8dded8');
  c.fillStyle=sea;c.fill(shore);
  c.save();c.clip(shore);
  for(const [color,weight] of [['#9ee5dc55',52],['#aff4e584',24],['#e5ffedb0',7]]){
    c.strokeStyle=color;c.lineWidth=weight*size;c.stroke(shore);
  }
  c.lineWidth=1.3;
  for(let i=0;i<w*h/3600;i++) {
    const x=noise(i+384)*w, y=noise(i+922)*h*.58, len=(6+noise(i+32)*16)*size;
    c.strokeStyle=i%3?'#dcfcff59':'#dfffff91';
    c.beginPath();c.moveTo(x,y);
    c.quadraticCurveTo(x+len*.25,y-2,x+len*.5,y);c.quadraticCurveTo(x+len*.75,y+2,x+len,y);c.stroke();
  }
  c.restore();
  c.lineWidth=1.6;c.strokeStyle='#f4fff3ce';c.stroke(shore);
  if (w>490 && h>250 && span>12000) {
    sail(c,w*.44,h*.187,size);
    sail(c,w*.83,h*.135,size*.73);
  }
  // The lighthouse on the ocean side of Cypress Point.
  if(a.s<=1040 && b.s>=1040) {
    const [x,y]=place(1040);
    c.save();c.translate(x,y-19*size);c.scale(size,size);
    oval(c,'#68896c',1,0,10,3.4);
    poly(c,'#fff6db',[-5,0,-3,-18,3,-18,5,0]);
    poly(c,'#ce5238',[-4,-6,-4,-11,4,-11,4,-6]);
    poly(c,'#ddd6c075',[1,0,1,-18,3,-18,5,0]);
    c.fillStyle='#473f3d';c.fillRect(-5,-19,10,3);c.fillRect(-3.5,-25,7,6);
    c.fillStyle='#ffdf80';c.fillRect(-2,-24,4,5);
    poly(c,'#a84432',[-5,-25,0,-29,5,-25]);
    c.restore();
  }
  const homes=groupPlots(route.districts.homes,line,58*scale);
  const farms=groupPlots(route.districts.fields,line,94*scale);
  const symbols=[];
  let lastX=-Infinity;
  for(const {plot:p,count} of homes) {
    const [x,y]=place(p.s);
    if (x-lastX<35*scale)continue;
    lastX=x;
    const offset=clamp((p.d||30)*(b.x-a.x)/span,31*scale,46*scale);
    const sy=Math.min(h-34,y+offset+(count>1?noise(p.seed)*28*scale:0));
    const dir=p.gateSide||1;
    c.beginPath();c.moveTo(x,y);c.quadraticCurveTo(x+dir*8*scale,y+11*scale,x,sy);
    c.lineWidth=3*scale;c.strokeStyle='#e7d9a5';c.stroke();
    const pair=count>1 && noise(p.seed+142)>.28;
    if(pair)symbols.push({x:x-12*scale,y:sy-7*scale,kind:'home',style:(p.style+1)%4,size:scale*.78});
    symbols.push({x:x+(pair?5:0)*scale,y:sy,kind:'home',style:p.style,size:scale});
    symbols.push({x:x+18*scale,y:sy-4*scale,kind:'pine',size:scale*.81});
  }
  const fields=[];
  for(const {plot} of farms) {
    const [x,y]=place(plot.s);
    const sy=y+size*(48+noise(plot.seed)*42);
    if(sy<h-32 && !symbols.some(p=>Math.abs(p.x-x)<32*size && Math.abs(p.y-sy)<26*size)){
      field(c,x,sy,size,plot.kind);
      fields.push({x,y:sy});
    }
  }
  for(let i=0;i<Math.floor(w/(32*size));i++){
    const x=(i+.5)*32*size, s=clamp(station(x),a.s,b.s);
    const trees=route.at(s).biome.trees;
    const y=place(s)[1];
    const group=1+Math.round(trees*4);
    const sy=y+(h-y-29)*(.23+noise(i+304)*.74);
    for(let j=0;j<group;j++) {
      const u=x+(noise(i*11+j)*32-16)*size, v=sy+(noise(i*17+j)*26-13)*size;
      if(fields.some(p=>Math.abs(p.x-u)<28*size && Math.abs(p.y-v+6*size)<17*size))continue;
      if(v<y+23 || v>h-31 || symbols.some(p=>p.kind==='home'&&Math.abs(p.x-u)<18*scale&&Math.abs(p.y-v)<22*scale))continue;
      symbols.push({x:u,y:v,kind:'pine',size:size*(.48+.64*noise(i*9+j+123))});
    }
  }
  for(const p of symbols.sort((a,b)=>a.y-b.y)){
    if(p.kind==='home')cottage(c,p.x,p.y,p.size,p.style);
    else pine(c,p.x,p.y,p.size);
  }
  // Keep text readable without shading the whole map.
  const corner=c.createRadialGradient(20,5,0,20,5,190);
  corner.addColorStop(0,'#14465ea1');corner.addColorStop(1,'#14465e00');
  c.fillStyle=corner;c.fillRect(0,0,w,h);
}
