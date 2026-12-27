import {detailGT3} from './convoy-detail.js';
// Pacific 126 paint lives in car-local metres, independent of UVs and wheel rotation.
const finishes = new WeakMap();
const coatSource = `
varying vec3 cvPoint;
uniform int cvSkin;
float cvBand(float d, float width) {
  float aa=clamp(fwidth(d)*.6,.0008,.024);
  return 1.-smoothstep(width-aa,width+aa,abs(d));
}
vec3 cvLivery(vec3 base){
  vec3 p=cvPoint;
  float x=abs(p.x), side=smoothstep(.63,.81,x);
  vec3 ivory=vec3(.96,.92,.81),ink=vec3(.012,.017,.029),sun=vec3(1.,.37,.018);
  vec3 contrast=dot(base,vec3(.21,.72,.07))>.39?ink:ivory;
  float banner=p.y-.4-.065*p.z;
  if(cvSkin==1){
    base=mix(base,contrast,cvBand(x-.132,.098));
    base=mix(base,contrast,cvBand(x-.264,.009));
    base=mix(base,contrast,side*cvBand(banner,.021));
  }else if(cvSkin==2){
    base=mix(base,ink,cvBand(p.x+.225,.168));
    base=mix(base,sun,cvBand(p.x+.057,.036));
    base=mix(base,sun,side*cvBand(banner-.035,.047));
    base=mix(base,ink,side*cvBand(banner+.071,.064));
  }else if(cvSkin==3){
    float wave=p.y-.39-.195*sin(1.65*p.z-.64)-.18*p.z;
    base=mix(base,vec3(.013,.051,.2),1.-smoothstep(-.02,.005,wave));
    base=mix(base,vec3(.026,.76,.74),cvBand(wave-.055,.047));
    base=mix(base,ivory,cvBand(wave-.135,.018));
    base=mix(base,ivory,cvBand(x-.445-.05*p.z,.021));
  }else if(cvSkin==4){
    float cross=p.z+.74*p.x-.29*p.y;
    base=mix(base,ink,smoothstep(.44,.46,cross));
    base=mix(base,ivory,cvBand(cross-.30,.068));
    base=mix(base,vec3(.95,.029,.012),cvBand(cross-.49,.087));
    base=mix(base,ink,cvBand(p.z+1.53+.49*p.x,.11));
  }else if(cvSkin==5){
    float line=x-.38+.144*cos(p.z*2.17);
    base=mix(base,ink,cvBand(line,.091));
    base=mix(base,vec3(.97,.55,.115),cvBand(line,.059));
    base=mix(base,vec3(.97,.55,.115),side*cvBand(banner,.045));
  }else if(cvSkin==6){
    float d=p.y+.56*p.x+.37*p.z;
    float band=fract(4.*d)-.5;
    base=mix(base,contrast,cvBand(band,.22)*cvBand(d-.62,.46));
    base=mix(base,vec3(.71,.99,.035),cvBand(d-.01,.086));
  }else if(cvSkin==7){
    float line=p.y+.235*p.z-.225*sin(p.z*3.+p.x*1.6);
    base=mix(base,vec3(.095,.014,.32),1.-smoothstep(.31,.34,line));
    base=mix(base,vec3(1.,.062,.36),cvBand(line-.39,.073));
    base=mix(base,ivory,cvBand(line-.5,.017));
  }
  return base;
}`;

export function applyPaint(root,style){
  if(!root || !style) return;
  root.traverse(node=>{
    const mat=node.material;
    if(!node.isMesh || !mat?.color || !(/^(NearPaint|FarPaint|Hood_body|Cabin_body)$/.test(node.name) || mat.name==='Paint' || mat.name==='body'))return;
    mat.color.setHex(style[0]);
    let skin=finishes.get(mat);
    if(!skin){
      skin={value:0};
      const before=mat.onBeforeCompile;
      const key=mat.customProgramCacheKey();
      mat.customProgramCacheKey=()=>key+'/convoy-livery-1';
      mat.onBeforeCompile=function(shader,renderer){
        before.call(this,shader,renderer);
        shader.uniforms.cvSkin=skin;
        shader.vertexShader='varying vec3 cvPoint;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ncvPoint=position;');
        shader.fragmentShader=coatSource+'\n'+shader.fragmentShader.replace('#include <color_fragment>','diffuseColor.rgb=cvLivery(diffuseColor.rgb);\n#include <color_fragment>');
      };
      finishes.set(mat,skin);mat.needsUpdate=true;
    }
    skin.value=style[1];
  });
}
const designs=[
 ['Solid',0xe5e8ec,'#bbc2cb'],
 ['Twin',0xc61e30,'#f6eee2 23%,#bf1730 23% 33%,#f6eee2 33% 55%,#bf1730 55%'],
 ['Apex',0x184881,'#184881 15%,#111824 15% 52%,#ffa629 52% 61%,#184881 61%'],
 ['Breakwater',0xeff4fb,'#eff4fb 50%,#10ccc8 50% 67%,#122f77 67%'],
 ['Sector',0xfac33e,'#fac33e 43%,#ffffea 43% 52%,#ed4033 52% 62%,#12171e 62%'],
 ['Crest',0x106352,'#106352 22%,#ffd072 22% 35%,#112222 35% 64%,#ffd072 64% 78%,#106352 78%'],
 ['Pulse',0x26292f,'#26292f 25%,#d9ff36 25% 35%,#26292f 35% 50%,#f5f1e1 50% 59%,#26292f 59%'],
 ['Afterglow',0x8953dd,'#8953dd 44%,#fff8eb 44% 50%,#ff459f 50% 66%,#451b86 66%']
];
const colors=['e5e8ec','34373d','ee3331','ff8615','ffce36','84c437','007c70','388ede','2b4090','a654ce'];
const hex=n=>'#'+n.toString(16).padStart(6,'0');
const key='pacific126.garage.v1';

// Radiance is sampled in linear space, with strips brighter than diffuse white.
// Broad overhead banks give the lacquer a distinct highlight at grazing angles.
function softboxes(T){
  const w=768,h=384,texels=new Uint16Array(w*h*4);
  const half=T.DataUtils.toHalfFloat;
  const ramps=x=>Math.min(1,Math.max(0,x));
  for(let y=0;y<h;y++){
    const lat=(y+.5)/h-.5;
    for(let x=0;x<w;x++){
      const lon=(x+.5)/w, index=(y*w+x)*4;
      const phase=lon*4%1;
      const base=lat<0?.055:.033+.19*lat;
      const box=(u,v,dx,dy)=>ramps((dx-Math.abs(phase-u))*96)*ramps((dy-Math.abs(lat-v))*196);
      const strip=box(.46,.119,.384,.023)*4.5+box(.44,.158,.332,.004)*4;
      const ceiling=box(.49,.306,.405,.071)*1.9+box(.51,.424,.22,.021)*3;
      const pillar=box(.933,.084,.024,.108)*6+box(.04,.088,.014,.092)*5;
      const warm=lon>.49?1:.86;
      texels[index]=half(base*.84+(strip+pillar)*warm+ceiling);
      texels[index+1]=half(base*.95+(strip+pillar)*.95+ceiling*.97);
      texels[index+2]=half(base*1.23+(strip+pillar)*(1.97-warm)+ceiling*.90);
      texels[index+3]=half(1);
    }
  }
  const texture=new T.DataTexture(texels,w,h,T.RGBAFormat,T.HalfFloatType);
  texture.mapping=T.EquirectangularReflectionMapping;
  texture.minFilter=texture.magFilter=T.LinearFilter;
  texture.needsUpdate=true;
  return texture;
}

function turntable(T,model){
  // The reflected copy shares all geometry and paint with the real car.
  const mirror=model.clone(true);
  mirror.scale.y*=-1;
  const shell=new T.Group();
  shell.add(mirror);
  const mat=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:`varying vec2 floorPos;
    void main(){
      vec4 world=modelMatrix*vec4(position,1.);
      floorPos=world.xz;
      gl_Position=projectionMatrix*viewMatrix*world;
    }`,
    fragmentShader:`varying vec2 floorPos;
    void main(){
      vec2 p=floorPos, q=abs(p);
      float d=length(p);
      float sky=1.-smoothstep(3.,11.,d);
      float falloff=exp(-.16*dot(p+vec2(-.84,.4),p+vec2(-.84,.4)));
      float glow=exp(-.018*dot(p,p));
      vec3 base=mix(vec3(.006,.009,.014),vec3(.082,.102,.134),glow);
      base+=falloff*vec3(.056,.055,.05);
      float edge=abs(length(p)-2.95);
      base*=1.-.4*(1.-smoothstep(0.,max(.009,fwidth(edge)),edge));
      vec2 tire=(q-vec2(.79,1.2285))/vec2(.194,.23);
      float pressure=exp(-dot(tire,tire));
      vec2 body=max(q-vec2(.51,1.5),0.)/vec2(.65,1.);
      float shade=exp(-dot(body,body)*1.65);
      base*=1.-max(.97*pressure,.965*shade);
      float grain=fract(sin(dot(floor(gl_FragCoord.xy),vec2(12.9898,78.233)))*43758.5453);
      base*=.967+.066*grain;
      gl_FragColor=vec4(base,sky*(.935+.065*max(shade,pressure)));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`
  });
  const plane=new T.Mesh(new T.PlaneGeometry(38,38),mat);
  plane.rotation.x=-Math.PI/2;
  plane.renderOrder=3;
  shell.add(plane);
  return shell;
}

function studio(T,canvas,model){
  const renderer=new T.WebGLRenderer({canvas,alpha:true,antialias:true,powerPreference:'low-power'});
  renderer.setPixelRatio(Math.min(2,Math.max(1.4,devicePixelRatio)));
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=.91;
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(29,1,.1,50);
  model.traverse(mesh=>{
    if(mesh.name.startsWith('Far'))mesh.visible=false;
    if(mesh.name==='NearPaint'){
      mesh.material=new T.MeshPhysicalMaterial({
        name:'Paint',vertexColors:true,metalness:.29,roughness:.23,
        clearcoat:1,clearcoatRoughness:.114,side:T.DoubleSide
      });
    }
    if(mesh.name==='NearWindow'){
      mesh.material=new T.MeshPhysicalMaterial({
        color:0x0a121e,metalness:.1,roughness:.13,clearcoat:.9,
        clearcoatRoughness:.135,envMapIntensity:.32,side:T.DoubleSide
      });
    }
  });
  detailGT3(T,model);
  scene.add(model,turntable(T,model),new T.HemisphereLight(0xe3f2ff,0x969ba6,.76));
  for(const [x,y,z,power,tint] of [[-4,5,-4,1.69,0xfff4e4],[1,3,4,2.75,0xc9e4ff],[2,1,-2,.56,0xfffcfa]]){
    const light=new T.DirectionalLight(tint,power);
    light.position.set(x,y,z);scene.add(light);
  }
  scene.environment=softboxes(T);
  let yaw=-.84,elevation=.236,zoom=1,drag=null,frame=0;
  function draw(){
    if(frame)return;
    frame=requestAnimationFrame(()=>{
      frame=0;
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if(!w||!h)return;
      camera.aspect=w/h;
      const distance=Math.max(6.35,10.55/camera.aspect)/zoom;
      const r=distance*Math.cos(elevation);
      camera.position.set(r*Math.sin(yaw),.64+distance*Math.sin(elevation),-r*Math.cos(yaw));
      camera.lookAt(0,.64,0);camera.updateProjectionMatrix();
      if(canvas.width!==Math.floor(w*renderer.getPixelRatio())||canvas.height!==Math.floor(h*renderer.getPixelRatio()))renderer.setSize(w,h,false);
      renderer.render(scene,camera);
    });
  }
  canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,yaw,elevation]};
  canvas.onpointermove=e=>{
    if(!drag)return;
    yaw=drag[2]+(e.clientX-drag[0])*.011;
    elevation=Math.min(1.38,Math.max(.05,drag[3]+(e.clientY-drag[1])*.007));draw();
  };
  canvas.onlostpointercapture=()=>{drag=null};
  canvas.addEventListener('wheel',e=>{
    e.preventDefault();
    zoom=Math.max(.85,Math.min(1.48,zoom*Math.exp(-e.deltaY*.001)));
    draw();
  },{passive:false});
  canvas.onkeydown=e=>{
    if(['ArrowLeft','ArrowRight'].includes(e.key)){
      e.preventDefault();yaw+=e.key==='ArrowLeft'?-.3:.3;draw();
    }
  };
  new ResizeObserver(draw).observe(canvas);
  return {update(style){applyPaint(model,style);draw()},reset(){yaw=-.84;elevation=.236;zoom=1;draw()}};
}

export function attachGarage(game,loadGLB){
  const trigger=document.createElement('button');
  trigger.type='button';trigger.id='paintOpen';
  trigger.innerHTML='<span></span>Paint garage <b></b> <i aria-hidden="true">›</i>';
  document.querySelector('#convoy').after(trigger);
  const popup=document.createElement('dialog');popup.id='paintStudio';
  popup.setAttribute('aria-labelledby','paintTitle');
  popup.innerHTML=`
    <div class="ps-stage">
      <div class="ps-heading"><div><small>PACIFIC 126  /  GARAGE</small><h2 id="paintTitle">911 GT3</h2></div><button type="button" id="paintCancel" aria-label="Cancel">×</button></div>
      <canvas tabindex="0" aria-label="3D preview. Drag or use left and right arrows to rotate."></canvas>
      <div class="ps-status"><span role="status">Preparing preview…</span><button type="button" id="paintView">Reset view</button></div>
    </div>
    <div class="ps-controls">
      <div class="ps-label">Livery <span id="paintName"></span></div>
      <div id="paintDesigns">${designs.map(([name,,pattern],i)=>`<button type="button" data-skin="${i}"><i style="background:${i?'linear-gradient(120deg,'+pattern+')':pattern}"></i>${name}</button>`).join('')}</div>
      <div class="ps-label"><label for="paintCustom">Body color</label><label class="ps-color"><input type="color" id="paintCustom"><span></span></label></div>
      <div id="paintSwatches">${colors.map(color=>`<button type="button" data-color="${color}" title="#${color}" aria-label="Paint #${color}" style="background:#${color}"></button>`).join('')}</div>
      <div class="ps-actions"><button type="button" id="paintReset">Factory white</button><button type="button" id="paintApply">Apply paint</button></div>
    </div>`;
  document.body.append(popup);
  const find=s=>popup.querySelector(s);
  const picker=find('#paintCustom');
  const status=find('[role=status]');
  let preview,loading=false,draft;
  function commit(style){
    game.paintStyle=style;
    applyPaint(game.engine.model,style);
    game.redraw();
  }
  try{
    const saved=JSON.parse(localStorage.getItem(key));
    if(Array.isArray(saved)&&saved.length===2&&saved.every(Number.isInteger)&&saved[0]>=0&&saved[0]<=0xffffff&&designs[saved[1]])commit(saved);
  }catch{}
  const current=()=>game.paintStyle?.slice()||[designs[0][1],0];
  function badge(){
    const [color,skin]=current();
    trigger.querySelector('span').style.background=hex(color);
    trigger.querySelector('b').textContent=designs[skin][0];
  }
  badge();
  function update(){
    const [color,skin]=draft;
    picker.value=hex(color);
    find('.ps-color span').textContent=hex(color).toUpperCase();
    find('#paintName').textContent=designs[skin][0];
    for(const btn of popup.querySelectorAll('[data-skin]'))btn.setAttribute('aria-pressed',+btn.dataset.skin===skin);
    for(const btn of popup.querySelectorAll('[data-color]'))btn.setAttribute('aria-pressed',parseInt(btn.dataset.color,16)===color);
    preview?.update(draft);
  }
  trigger.onclick=async()=>{
    draft=current();popup.showModal();update();
    if(preview||loading)return;
    loading=true;
    try{
      const {scene}=await loadGLB('./model/convoy.glb');
      preview=studio(game.engine.ctx.THREE,find('canvas'),scene);
      status.textContent=matchMedia('(pointer:fine)').matches?'Drag to rotate · Scroll to zoom':'Drag to rotate';update();
    }catch(error){
      console.warn('Preview unavailable',error);status.textContent='Preview unavailable · Apply still works';
    }finally{loading=false}
  };
  popup.onkeydown=e=>e.stopPropagation();
  find('#paintDesigns').onclick=e=>{
    const btn=e.target.closest('[data-skin]');if(!btn)return;
    const i=+btn.dataset.skin;draft=[designs[i][1],i];update();
  };
  find('#paintSwatches').onclick=e=>{
    if(!e.target.dataset.color)return;
    draft[0]=parseInt(e.target.dataset.color,16);update();
  };
  picker.oninput=()=>{draft[0]=parseInt(picker.value.slice(1),16);update()};
  find('#paintView').onclick=()=>preview?.reset();
  find('#paintReset').onclick=()=>{draft=[designs[0][1],0];update()};
  find('#paintCancel').onclick=()=>popup.close();
  find('#paintApply').onclick=()=>{
    commit(draft.slice());badge();
    try{localStorage.setItem(key,JSON.stringify(game.paintStyle))}catch{}
    popup.close();
  };
}
