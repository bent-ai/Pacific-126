import {spawn} from 'node:child_process';
import {validTrafficSnapshot} from './public/assets/convoy-traffic.js';
import {createServer} from 'node:http';
import {randomBytes} from 'node:crypto';
import {createReadStream, readdirSync, statSync} from 'node:fs';
import {networkInterfaces} from 'node:os';
import {extname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {WebSocketServer, WebSocket} from 'ws';

const root = fileURLToPath(new URL('./public/',import.meta.url));
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.css':'text/css','.json':'application/json','.jpg':'image/jpeg','.png':'image/png',
  '.webp':'image/webp','.glb':'model/gltf-binary','.wav':'audio/wav','.txt':'text/plain; charset=utf-8'};
const files = new Map();
function index(dir=''){
  for(const item of readdirSync(join(root,dir),{withFileTypes:true})){
    const path=dir+'/'+item.name;
    if(item.name.startsWith('.') || item.name==='_headers') continue;
    if(item.isDirectory()) index(path);
    if(item.isFile()) files.set(path,join(root,path));
  }
}
index();
const server=createServer((req,res)=>{
  const path=req.url.split('?')[0];
  if(path==='/rooms' && req.method==='GET'){
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
    return res.end(JSON.stringify(Array.from(rooms.values(),summary)));
  }
  const file=files.get(path==='/'?'/index.html':path);
  if(!file || !['HEAD','GET'].includes(req.method)) return res.writeHead(404).end();
  const stat=statSync(file,{throwIfNoEntry:false});
  if(!stat) return res.writeHead(404).end();
  const tag='"'+stat.size+'-'+stat.mtimeMs+'"';
  res.setHeader('Cache-Control','no-cache');
  res.setHeader('ETag',tag);
  res.setHeader('Referrer-Policy','no-referrer');
  if(req.headers['if-none-match']===tag) return res.writeHead(304).end();
  res.writeHead(200,{'Content-Type':types[extname(file)] || 'application/octet-stream','Content-Length':stat.size});
  if(req.method==='HEAD') return res.end();
  const stream=createReadStream(file);
  res.on('close',()=>stream.destroy());
  stream.on('error',()=>res.destroy()).pipe(res);
});

import {scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(scrypt);
const rooms=new Map(),attempts=new Map();
const wss=new WebSocketServer({noServer:true,maxPayload:32768,perMessageDeflate:false});
server.on('upgrade',(req,socket,head)=>{
  let origin;
  try {origin=new URL(req.headers.origin)} catch {return socket.destroy()}
  if(!['http:','https:'].includes(origin.protocol)||origin.host!==req.headers.host||
    req.url!=='/convoy'||wss.clients.size>=512) return socket.destroy();
  wss.handleUpgrade(req,socket,head,ws=>connect(ws,req.socket.remoteAddress));
});
function send(ws,data){
  if(ws.readyState===WebSocket.OPEN && ws.bufferedAmount<65536) ws.send(JSON.stringify(data));
}
function summary(room){
  return {code:room.code,name:room.name,locked:room.locked,protected:!!room.key,
    count:room.members.size,host:room.members.keys().next().value};
}
function allow(address){
  const now=Date.now();
  const recent=(attempts.get(address)||[]).filter(t=>now-t<30000);
  if(recent.length>=12)return false;
  recent.push(now);attempts.set(address,recent);return true;
}
let hashing=0;
async function passwordKey(password,salt,address){
  if(!allow(address)||hashing>=4)throw Error('Try again shortly');
  hashing++;
  try{return await derive(password,salt,32)}finally{hashing--}
}
function connect(ws,address){
  let room,id,member,busy=false,budget=45,last=Date.now();
  ws.alive=true;
  ws.on('error',()=>ws.terminate());
  ws.on('pong',data=>{
    ws.alive=true;
    if(ws.stamp && data.toString()===String(ws.stamp)){
      ws.latency=Math.max(1,Math.round(performance.now()-ws.stamp));ws.stamp=null;
    }
  });
  const probe=()=>{
    if(ws.readyState===1&&!ws.stamp){ws.stamp=performance.now();ws.ping(String(ws.stamp))}
  };
  probe();
  const probes=setInterval(probe,2500);
  const timeout=setTimeout(()=>ws.close(4001,'Join timeout'),12000);
  const reject=reason=>ws.close(4001,reason);
  async function join(msg){
    const {code,password='',name=''}=msg;
    if(typeof password!=='string'||password.length>64||typeof name!=='string'||name.length>36||
       !['create','join'].includes(msg.type))return reject('Invalid room details');
    let target;
    if(msg.type==='create'){
      const salt=randomBytes(16);
      const key=password?await passwordKey(password,salt,address):null;
      if(ws.readyState!==1)return;
      let fresh;
      do{fresh=randomBytes(4).toString('hex').toUpperCase()}while(rooms.has(fresh));
      const title=name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim();
      target={code:fresh,name:title||'Pacific Drive '+fresh.slice(0,4),settings:{density:45,rain:false,night:false},members:new Map(),locked:false,salt,key};
      rooms.set(fresh,target);
    }else{
      target=rooms.get(code);
      if(!target)return reject('Room expired');
      if(target.locked)return reject('Room locked');
      if(target.members.size>=8)return reject('Room full');
      if(target.key){
        if(!password)return reject('Password required');
        const key=target.key;
        const proof=await passwordKey(password,target.salt,address);
        if(ws.readyState!==1)return;
        if(rooms.get(code)!==target)return reject('Room expired');
        if(key!==target.key||!timingSafeEqual(key,proof))return reject('Wrong password');
      }
      if(target.locked)return reject('Room locked');
      if(target.members.size>=8)return reject('Room full');
    }
    clearTimeout(timeout);
    room=target;id=1;
    while(room.members.has(id))id++;
    member={ws,state:null};
    room.members.set(id,member);
    send(ws,{type:'welcome',id,settings:room.settings,...summary(room)});
  }
  async function receive(data,binary){
    const now=Date.now();
    budget=Math.min(45,budget+(now-last)*.035)-1;last=now;
    if(binary||budget<0)return ws.close(4002,'Invalid input');
    let state;
    try{state=JSON.parse(data.toString())}catch{return ws.close(4002,'Invalid JSON')}
    if(!member){
      if(busy||!state)return reject('Invalid request');
      busy=true;await join(state);busy=false;return;
    }
    if(state?.type==='settings'){
      if(id!==summary(room).host)return send(ws,{type:'denied'});
      const {density,rain,night}=state;
      if(!Number.isInteger(density)||density<0||density>100||typeof rain!=='boolean'||typeof night!=='boolean')
        return ws.close(4002,'Invalid settings');
      room.settings={density,rain,night};
      return;
    }
    if(state?.type==='traffic'){
      if(id!==summary(room).host||!room.settings.density)return;
      if(Date.now()-(room.lastTraffic||0)<85)return;
      if(!validTrafficSnapshot(state.cars))return ws.close(4002,'Invalid cars');
      room.lastTraffic=Date.now();
      for(const peer of room.members.values())if(peer!==member)send(peer.ws,state);
      return;
    }
    if(state?.type==='lock'){
      if(id!==summary(room).host||typeof state.locked!=='boolean')return send(ws,{type:'denied'});
      room.locked=state.locked;
      return;
    }
    if(state?.type==='password'){
      if(busy||id!==summary(room).host||typeof state.password!=='string'||state.password.length>64)
        return send(ws,{type:'denied'});
      busy=true;
      try{
        const salt=randomBytes(16);
        const key=state.password?await passwordKey(state.password,salt,address):null;
        if(ws.readyState===1&&id===summary(room).host){
          room.salt=salt;room.key=key;send(ws,{type:'saved'});
        }
      }catch{send(ws,{type:'denied'})}finally{busy=false}
      return;
    }
    // Route metres, lateral offset, yaw, speed, brake, steer, paused, paint, skin.
    if(!Array.isArray(state)||state.length!==10||!state.every(Number.isFinite)||
       state[0]<-150||state[0]>126200||Math.abs(state[1])>100||
       Math.abs(state[2])>4||Math.abs(state[3])>150||state[4]<0||state[4]>1||
       Math.abs(state[5])>2||![0,1].includes(state[6])||
       !Number.isInteger(state[7])||state[7]<-1||state[7]>0xffffff||
       !Number.isInteger(state[8])||state[8]<0||state[8]>7||![0,1].includes(state[9])) return ws.close(4002,'Invalid position');
    member.state=[id,...state];
  }
  ws.on('message',(data,binary)=>receive(data,binary).catch(()=>reject('Try again shortly')));
  ws.on('close',()=>{
    clearInterval(probes);clearTimeout(timeout);
    if(!room)return;
    room.members.delete(id);
    if(!room.members.size)rooms.delete(room.code);
  });
}
setInterval(()=>{
  for(const room of rooms.values()){
    const players=Array.from(room.members.values(),p=>p.state&&[...p.state,p.ws.latency??0]).filter(Boolean);
    const frame={type:'frame',players,settings:room.settings,...summary(room)};
    for(const {ws} of room.members.values())send(ws,frame);
  }
},50).unref();
setInterval(()=>{
  for(const [ip,times] of attempts)if(Date.now()-times.at(-1)>30000)attempts.delete(ip);
  for(const ws of wss.clients){
    if(!ws.alive){ws.terminate();continue}
    ws.alive=false;
  }
},15000).unref();
const lan=process.argv.includes('--lan');
const local=Object.values(networkInterfaces()).flat()
  .filter(n=>n.family==='IPv4'&&!n.internal&&/^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address))
  .sort((a,b)=>Number(b.address.startsWith('192.168.'))-Number(a.address.startsWith('192.168.')));
if(lan&&!local.length)throw Error('Connect to a private network before starting LAN mode.');
const bind=lan?local[0].address:(process.env.HOST||'127.0.0.1');
server.listen(Number(process.env.PORT??8080),bind,()=>{
  const {port,address}=server.address();
  const url='http://'+(address==='0.0.0.0'?'127.0.0.1':address)+':'+port;
  console.log('Pacific 126  '+url);
  if(lan)console.log('Share this address only on your trusted local network.');
  if(process.argv.includes('--open')&&process.platform==='win32'){
    spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true,stdio:'ignore'}).unref();
  }
});
