import {installTraffic} from './convoy-traffic.js';
import {createCars,CAR_COLORS} from './convoy-cars.js';
import {installMap} from './convoy-map.js';
import {captureDrive, findLanding, findRoadLanding, land, overlaps} from './convoy-landing.js';

const byId=id=>document.getElementById(id);
const valid=code=>/^[A-F0-9]{8}$/.test(code);
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));

export function attachConvoy(game,loadGLB){
  const ride=byId('ride');
  ride.insertAdjacentHTML('afterbegin',`<div id="convoy">
    <button id="cvOpen" type="button"><b>Multiplayer</b><span id="cvStatus">Browse rooms</span><i>›</i></button>
    <div id="cvLive" hidden>
      <div class="cv-row"><button type="button" id="cvCopy">Copy invite</button>
        <button type="button" id="cvCatch">Regroup</button><button type="button" id="cvLeave">Leave</button></div>
      <div id="cvInfo"></div>
    </div>
    <button type="button" id="cvMenuMap">Route map · M</button>
    </div>`);
  document.body.insertAdjacentHTML('beforeend',`<div id="cvStack"><div id="cvHud" hidden></div>
    <button id="cvMapKey" type="button" aria-label="Route map (M)"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 5l6-2 6 3 6-2v15l-6 2-6-3-6 2zM9 3v15M15 6v15"/></svg>Map <kbd>M</kbd></button></div><div id="cvTags"></div>
    <dialog id="cvLobby" aria-labelledby="cvTitle">
      <header><div><small>PACIFIC 126 &nbsp; / &nbsp; ONLINE</small><h2 id="cvTitle">Multiplayer</h2></div>
      <button id="cvClose" aria-label="Close">×</button></header>
      <div id="cvSetup">
        <div id="cvBrowse">
          <div class="cv-line"><button id="cvCreate" class="primary">Create room</button><button id="cvEnter">Join by code</button></div>
          <div class="cv-line cv-sub"><strong>Live rooms</strong><button id="cvRefresh">Refresh ↻</button></div>
          <div id="cvList"></div>
          <p>Up to 8 drivers per room. All rooms on this server appear here.</p>
        </div>
        <form id="cvForm">
          <label id="cvNameRow">Room name<input id="cvName" maxlength="36" placeholder="Sunday drive" autocomplete="off"></label>
          <label id="cvCodeRow">Room code<input id="cvCode" maxlength="8" spellcheck="false" autocomplete="off" placeholder="8 characters"></label>
          <label>Password<input id="cvPassword" type="password" maxlength="64" autocomplete="off" placeholder="Optional"></label>
          <p id="cvHelp"></p>
          <div class="cv-line"><button type="button" id="cvBack">Back</button><button class="primary" id="cvJoin">Join room</button></div>
        </form>
      </div>
      <div id="cvManage" hidden>
        <h3 id="cvRoomTitle"></h3><p id="cvRoomMeta"></p>
        <div class="cv-head"><span>Driver</span><span>Status</span><span>Speed</span><span>Ping</span></div>
        <div id="cvDrivers"></div>
        <fieldset id="cvRules"><legend>Road conditions · Host</legend>
          <label>Traffic <output id="cvValue">45%</output><input type="range" min="0" max="100" step="5" id="cvDensity"></label>
          <div class="cv-line"><label><input type="checkbox" id="cvRain"> Rain</label><label><input type="checkbox" id="cvNight"> Night</label></div>
        </fieldset>
        <div id="cvAdmin">
          <button id="cvLock">Lock room</button><p>Locking blocks new drivers, including anyone with an invite.</p>
          <form id="cvSet"><label>Room password<input id="cvNewPass" maxlength="64" type="password" placeholder="New password" autocomplete="off" required></label>
          <div class="cv-line"><button class="primary">Set password</button><button id="cvRemove" type="button">Remove password</button></div></form>
        </div>
        <button id="cvExit">Leave room</button>
      </div>
      <div id="cvMessage" role="status"></div>
    </dialog>`);
  const lobby=byId('cvLobby'), message=byId('cvMessage'),form=byId('cvForm');
  let creating=false, refresh, current, secret='',refreshId=0;
  const status=byId('cvStatus'), hud=byId('cvHud'), input=byId('cvCode');
  const peers=new Map(),engine=game.engine, pos=new engine.ctx.THREE.Vector3();
  let socket=null,room='',me=0,retry=0,timer,spawn=false,updateCars,lastLabel=0,feedback;
  const setStatus=s=>{if(status.textContent!==s)status.textContent=s};
  const setHash=code=>history.replaceState(null,'',location.pathname+location.search+(code?'#room='+code:''));
  const traffic=installTraffic(game);
  let role='solo', shared=null, lastRoster=0, myPing=0;
  const map=installMap(game,()=>[
    {id:me,self:true,s:game.car.s,speed:game.car.speed},
    ...Array.from(peers.values(),peer=>peer.last)
  ],jumpTo,CAR_COLORS);
  byId('cvMapKey').onclick=byId('cvMenuMap').onclick=map.open;
  const ping=value=>value?value+' ms':'…';
  function roster(players){
    const now=performance.now();
    if(!lobby.open||now-lastRoster<400)return;
    lastRoster=now;
    const rows=byId('cvDrivers');
    rows.replaceChildren();
    for(const [id,s,,,speed,,,paused,color,,ghost,latency] of players){
      const row=document.createElement('div');
      row.style.setProperty('--swatch',color<0?CAR_COLORS[id-1]:'#'+color.toString(16).padStart(6,'0'));
      const fields=['P'+id+(id===me?' · You':'')+(id===current.host?' ★':''),
        ghost?'Ghost':paused?'Paused':'Driving',
        Math.round(Math.abs(speed)*3.6)+' km/h',ping(latency)];
      for(const value of fields){
        const cell=document.createElement('span');cell.textContent=value;row.append(cell);
      }
      rows.append(row);
    }
  }
  function rules(next,settings){
    if(role===next&&shared&&shared.density===settings.density&&shared.rain===settings.rain&&shared.night===settings.night)return;
    const changed=role!==next||shared?.density!==settings.density;
    role=next;shared=settings;
    game.convoyDensity=role==='host'?settings.density/100:0;
    if(changed){
      traffic.setMode(role,settings.density/100);
      game.resetTraffic();
    }
    const solo=role==='solo';
    game.setRoomWeather(solo?!!game.config.night:settings.night,solo?!!game.config.rain:settings.rain);
    for(const key of ['driveNight','driveRain'])byId(key).disabled=!solo;
    byId('cvDensity').value=settings.density;
    byId('cvValue').textContent=settings.density?settings.density+'%':'Off';
    byId('cvRain').checked=settings.rain;
    byId('cvNight').checked=settings.night;
    byId('cvRules').disabled=role!=='host';
    game.redraw();
  }
  function publishRules(){
    if(role!=='host'||!me)return;
    const settings={rain:byId('cvRain').checked,night:byId('cvNight').checked,density:+byId('cvDensity').value};
    admin({type:'settings',...settings});
  }
  byId('cvDensity').oninput=e=>byId('cvValue').textContent=+e.target.value?e.target.value+'%':'Off';
  for(const id of ['cvDensity','cvRain','cvNight'])byId(id).onchange=publishRules;
  setInterval(()=>{
    if(role!=='host'||!me||!game.convoyDensity||socket?.readyState!==1||socket.bufferedAmount>32768)return;
    admin({type:'traffic',cars:traffic.pack()});
  },150);
  function clear(){
    map.close();
    game.arrivalBlocked=null;
    for(const peer of peers.values()) peer.tag.remove();
    peers.clear();traffic.setDrivers([]);
    updateCars?.([]);
  }
  function mode(active){
    game.inConvoy=active;
    byId('cvSetup').hidden=active;
    byId('cvLive').hidden=!active;
    byId('traffic').closest('label').hidden=active;
    byId('flow').hidden=active;
    byId('cvCreate').disabled=byId('cvJoin').disabled=false;
    if(!active){
      hud.hidden=true;
      rules('solo',{density:0,rain:false,night:false});
    }
    game.resetTraffic();game.redraw();
  }
  function leave(message='Browse rooms'){
    clearTimeout(timer);clearTimeout(feedback);
    const old=socket;socket=null;old?.close();
    clear();room='';me=0;retry=0;spawn=false;current=null;secret='';
    mode(false);setHash('');setStatus(message);
    byId('cvCopy').textContent='Copy invite';
  }
  function obstacles(){
    const {convoy,_lanes}=game.traffic;
    const cars=(convoy.guest?convoy.guestLanes():_lanes).flat();
    for(const {last,pose} of peers.values())cars.push(last,pose);
    return cars;
  }
  function jumpTo(id,drive){
    if(Number.isFinite(id?.station)){
      return arrive(findRoadLanding(id.station,game.car.lateral,obstacles(),game.route.length),drive);
    }
    const peer=peers.get(id);
    if(!peer || !me || socket?.readyState!==1)return 'Driver unavailable. Select another driver.';
    if(performance.now()-peer.last.at>1100)return 'Waiting for a fresh position. Try again.';
    const target=peer.last;
    // Joining a room keeps the familiar staggered start behind the lead car.
    const near=drive?target:{...target,s:target.s-10};
    return arrive(findLanding(near,obstacles(),game.route.length),drive);
  }
  function arrive(spot,drive){
    if(!spot)return 'No clear lane nearby. Try again in a moment.';
    land(game,spot,drive);
    if(role!=='guest' && Math.abs(spot.s-game.traffic._station)>12)game.resetTraffic();
    if(game.paused)game.panel.show();
    if(drive){
      // Two clients can select the same free slot before the next frame
      // reaches either one. Break that tie by driver ID during the slow start.
      const until=performance.now()+850;
      game.arrivalBlocked=()=>{
        const {s,lateral}=game.car;
        if(performance.now()<until && Math.abs(s-spot.s)<4){
          for(const {last:p} of peers.values()){
            if(p.id>=me || !p.ghost || Math.abs(p.s-s)>5 || Math.abs(p.lateral-lateral)>2.2)continue;
            const alternate=findLanding(spot,obstacles(),game.route.length);
            if(alternate){land(game,alternate,drive);transmit()}
            break;
          }
        }
        // Keep contacts disabled until clear, including delayed traffic packets.
        if(game.media.driveRate<1)return true;
        const nearby=obstacles();
        const blocking=nearby.find(c=>overlaps(s,lateral,c));
        if(!blocking)return false;
        // A queue can close around a stopped arrival. Recheck both lanes
        // instead of leaving two stationary vehicles in a permanent ghost.
        if(Math.abs(game.car.speed)<.5 && Math.abs(blocking.speed||0)<.5){
          const next=findRoadLanding(s,lateral,nearby,game.route.length);
          if(next){
            land(game,next,captureDrive(game.car));
            transmit();
            return false;
          }
        }
        return true;
      };
    }
    transmit();
    return '';
  }
  function regroup(){
    if(peers.size)jumpTo(peers.keys().next().value);
  }
  function transmit(){
    if(!me||socket?.readyState!==1||socket.bufferedAmount>2048)return;
    const c=game.car;
    socket.send(JSON.stringify([c.s,c.lateral,c.yaw,game.paused?0:c.speed*(game.media?.driveRate??1),clamp(c.brake,0,1),c.steerAngle,+game.paused,...(game.paintStyle??[-1,0]),+!!game.media?.ghost]));
  }
  function receive(players){
    const now=performance.now(),seen=new Set();
    for(const [id,s,lateral,yaw,speed,brake,steer,paused,color,skin,ghost,latency] of players){
      if(id===me){myPing=latency;continue}
      seen.add(id);
      const last={id,s,lateral,yaw,speed,brake,steer,paused,color,skin,ghost,latency,at:now};
      let peer=peers.get(id);
      if(!peer){
        const tag=document.createElement('span');tag.hidden=true;tag.style.setProperty('--driver',CAR_COLORS[id-1]);byId('cvTags').append(tag);
        peer={tag,last,samples:[],pose:{...last,spin:0}};
        peers.set(id,peer);
      }
      if(Math.abs(s-peer.last.s)>25||now-peer.last.at>500)peer.samples.length=0;
      peer.last=last;peer.samples.push(last);
      if(peer.samples.length>10)peer.samples.shift();
    }
    for(const [id,p] of peers)if(!seen.has(id)){p.tag.remove();peers.delete(id)}
    traffic.setDrivers(peers.values());
    if(spawn && peers.size){spawn=false;regroup()}
    if(players.some(p=>p[0]===me)) spawn=false;
    byId('cvCatch').disabled=!peers.size;
    const count=peers.size+1;
    setStatus(room+' · '+count+'/8');
    const note=(role==='host'?'Host':'Driver '+me)+' · '+ping(myPing)+' · '+(peers.size?'Room settings above':'Waiting for friends');
    if(byId('cvInfo').textContent!==note)byId('cvInfo').textContent=note;
  }
  function manage(msg){
    const host=msg.host===me;
    current=msg;
    rules(host?'host':'guest',msg.settings);
    byId('cvRoomTitle').textContent=msg.name;
    byId('cvRoomMeta').textContent=room+'  ·  '+msg.count+'/8  ·  '+(host?'You are the host':'Host P'+msg.host)+'  ·  '+(msg.locked?'Locked':msg.protected?'Password protected':'Open');
    byId('cvAdmin').hidden=!host;
    byId('cvLock').textContent=msg.locked?'Unlock room':'Lock room';
    byId('cvRemove').disabled=!msg.protected;
  }
  function connect(code,reconnecting=false){
    if(!reconnecting){retry=0;spawn=code!=='new'}
    byId('cvJoin').disabled=true;
    message.textContent=reconnecting?'Reconnecting…':'Connecting…';
    setStatus(message.textContent);
    const ws=socket=new WebSocket((location.protocol==='https:'?'wss://':'ws://')+location.host+'/convoy');
    const deadline=setTimeout(()=>ws.close(),9000);
    ws.onopen=()=>{
      if(ws!==socket)return;
      ws.send(JSON.stringify({type:code==='new'?'create':'join',code,password:secret,name:byId('cvName').value}));
    };
    ws.onmessage=event=>{
      if(socket!==ws)return;
      const msg=JSON.parse(event.data);
      if(msg.type==='welcome'){
        clearTimeout(deadline);room=msg.code;me=msg.id;retry=0;
        current=null;setHash(room);mode(true);transmit();manage(msg);
        message.textContent='';byId('cvPassword').value='';lobby.close();
      }else if(msg.type==='frame'){
        if(!current||['host','count','protected','locked'].some(k=>current[k]!==msg[k]))manage(msg);
        rules(msg.host===me?'host':'guest',msg.settings);
        receive(msg.players);roster(msg.players);
      }else if(msg.type==='traffic'){if(role==='guest')traffic.receive(msg.cars)}else if(msg.type==='saved'){
        secret=byId('cvNewPass').value;byId('cvNewPass').value='';message.textContent='Password updated';
      }else if(msg.type==='denied')message.textContent='Change unavailable. Try again shortly.';
    };
    ws.onclose=event=>{
      clearTimeout(deadline);
      if(socket!==ws)return;
      clear();me=0;
      if(room && event.code!==4001 && event.code!==4002 && retry++<5){
        hud.textContent='Reconnecting…';setStatus('Reconnecting…');
        timer=setTimeout(()=>connect(room,true),Math.min(5000,retry*900));return;
      }
      const reason=event.code===4001?event.reason:'Server unavailable';
      leave(reason);
      if(game.paused){
        edit(code,code==='new',reason.includes('password')||reason.includes('Password'));
        message.textContent=reason;
      }
    };
  }
  function openLobby(){
    message.textContent='';
    if(!lobby.open)lobby.showModal();
    byId('cvSetup').hidden=!!room;
    byId('cvManage').hidden=!room;
  }
  function edit(code='',create=false,password=false){
    openLobby();clearInterval(refresh);
    creating=create;
    form.hidden=false;byId('cvBrowse').hidden=true;
    byId('cvCodeRow').hidden=create;byId('cvNameRow').hidden=!create;
    input.value=create?'':code;
    const pass=byId('cvPassword');pass.value='';pass.required=password;
    pass.placeholder=password?'Required':'Optional';
    byId('cvJoin').textContent=create?'Create room':'Join room';
    byId('cvHelp').textContent=create?'The room name and code will be public on this server. Use a unique game password.':'Use the code shown in the host’s Drive menu.';
    (create?byId('cvName'):password?pass:input).focus();
  }
  async function list(){
    const list=byId('cvList'),id=++refreshId;
    try{
      const res=await fetch('/rooms',{cache:'no-store'});
      if(!res.ok)throw Error();
      const entries=await res.json();
      if(id!==refreshId)return;
      const signature=JSON.stringify(entries);
      if(signature===list.dataset.version)return;
      list.dataset.version=signature;list.replaceChildren();
      if(!entries.length)list.textContent='No rooms yet. Create one to start a drive.';
      for(const item of entries){
        const row=document.createElement('button'),title=document.createElement('b'),desc=document.createElement('span');
        title.textContent=item.name;
        const full=item.count>=8;
        desc.textContent=item.count+'/8  ·  '+(item.locked?'Locked':full?'Full':item.protected?'Password':'Join →');
        row.disabled=item.locked||full;
        row.append(title,desc);
        row.onclick=()=>{
          edit(item.code,false,item.protected);
          if(!item.protected){secret='';connect(item.code)}
        };
        list.append(row);
      }
    }catch{delete list.dataset.version;list.textContent='Room list unavailable. Start the multiplayer server.'}
  }
  function browse(){
    openLobby();
    if(room)return;
    form.hidden=true;byId('cvBrowse').hidden=false;
    clearInterval(refresh);list();refresh=setInterval(list,2000);
  }
  byId('cvOpen').onclick=browse;
  byId('cvClose').onclick=()=>lobby.close();
  lobby.onclose=()=>{
    clearInterval(refresh);message.textContent='';byId('cvNewPass').value='';byId('cvPassword').value='';
    if(!room&&socket)leave();
  };
  lobby.addEventListener('keydown',e=>e.stopPropagation());
  byId('cvRefresh').onclick=list;
  byId('cvCreate').onclick=()=>edit('',true);
  byId('cvEnter').onclick=()=>edit();
  byId('cvBack').onclick=()=>{if(socket)leave();browse()};
  form.onsubmit=e=>{
    e.preventDefault();
    const code=input.value.trim().toUpperCase();
    if(!creating&&!valid(code)){message.textContent='Enter an 8-character room code';return}
    secret=byId('cvPassword').value;
    connect(creating?'new':code);
  };
  const admin=change=>{if(socket?.readyState===1)socket.send(JSON.stringify(change))};
  byId('cvLock').onclick=()=>admin({type:'lock',locked:!current.locked});
  byId('cvSet').onsubmit=e=>{e.preventDefault();admin({type:'password',password:byId('cvNewPass').value})};
  byId('cvRemove').onclick=()=>{byId('cvNewPass').value='';admin({type:'password',password:''})};
  byId('cvExit').onclick=()=>{leave();lobby.close()};
  byId('cvLeave').onclick=()=>leave();
  byId('cvCatch').onclick=regroup;
  byId('cvCopy').onclick=async e=>{
    const btn=e.currentTarget;
    const url=location.origin+location.pathname+'#room='+room;
    try{await navigator.clipboard.writeText(url)}
    catch{window.prompt('Copy this invite link',url);return}
    btn.textContent='Copied';clearTimeout(feedback);
    feedback=setTimeout(()=>btn.textContent='Copy invite',1600);
  };
  const code=new URLSearchParams(location.hash.slice(1)).get('room');
  if(valid(code)){edit(code);connect(code)}
  setInterval(transmit,50);
  addEventListener('pagehide',()=>{clearTimeout(timer);const old=socket;socket=null;old?.close()});
  addEventListener('pageshow',e=>{if(e.persisted&&room&&!socket)connect(room,true)});
  game.convoyClock=traffic.advance;
  game.convoyFrame=()=>{
    if(game.arrivalBlocked && !game.media.active && !game.arrivalBlocked())
      game.arrivalBlocked=null;
    if(!me)return;
    const now=performance.now(),target=now-105,visible=[];
    for(const {samples,pose} of peers.values()){
      while(samples.length>1 && samples[1].at<=target)samples.shift();
      const a=samples[0],b=samples[1]||a;
      const k=a===b?0:clamp((target-a.at)/(b.at-a.at),0,1);
      pose.ghost=!!b.ghost;
      pose.style=b.color<0?null:[b.color,b.skin];
      const prev=pose.s;
      for(const field of ['s','lateral','speed','brake','steer'])pose[field]=a[field]+(b[field]-a[field])*k;
      pose.yaw=a.yaw+wrap(b.yaw-a.yaw)*k;
      pose.spin=(pose.spin+(pose.s-prev)/.35)%(2*Math.PI);
      const gap=Math.abs(pose.s-game.car.s);
      if(gap<480&&(gap>3.8||Math.abs(pose.lateral-game.car.lateral)>1.8))visible.push(pose);
    }
    if(visible.length&&!updateCars)updateCars=createCars(engine,loadGLB);
    updateCars?.(visible);
  };
  game.convoyLabels=()=>{
    const now=performance.now(), show=!game.paused&&!game.media?.active&&!document.body.classList.contains('hud-off');
    byId('cvStack').hidden=!show;
    if(!me)return;
    hud.hidden=!show;
    const lines=[];
    for(const {tag,pose,last} of peers.values()){
      const delta=pose.s-game.car.s;
      const dist=Math.abs(delta);
      if(now-lastLabel>160)lines.push('P'+pose.id+'  '+(last.ghost?'GHOST  ':last.paused?'Ⅱ  ':'')+(delta>=0?'+':'−')+
        (dist<1000?Math.round(dist)+' m':(dist/1000).toFixed(1)+' km'));
      tag.hidden=true;
      if(!show||dist>220)continue;
      game.route.point(pose.s,pose.lateral,0,pos);
      pos.y+=1.84;pos.project(engine.driver.world);
      if(Math.abs(pos.z)>1||Math.abs(pos.x)>.98||Math.abs(pos.y)>.98)continue;
      tag.hidden=false;
      tag.style.transform='translate('+((pos.x+1)*innerWidth/2)+'px,'+((1-pos.y)*innerHeight/2)+'px) translate(-50%,-100%)';
      if(now-lastLabel>160||!tag.textContent)tag.textContent='P'+pose.id+(pose.ghost?' · GHOST · ':' · ')+Math.round(Math.abs(pose.speed)*3.6)+' km/h';
    }
    if(now-lastLabel>160){
      hud.textContent=['CONVOY   '+(peers.size+1)+'/8    ·    P'+me+'    '+ping(myPing),...lines].join('\n');
      lastLabel=now;
    }
  };
}
