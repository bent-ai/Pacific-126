import {spawn} from 'node:child_process';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
const proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:0,HOST:'127.0.0.1'},stdio:['ignore','pipe','inherit']});
const clients=[];
const deadline=setTimeout(()=>{proc.kill();throw Error('Timeout')},12000);
try{
  const url=(await once(proc.stdout,'data'))[0].toString().trim().split(' ').pop();
  const open=(code,password='')=>{
    const client=new WebSocket(url.replace('http','ws')+'/convoy',{origin:url});
    client.on('open',()=>client.send(JSON.stringify({type:code==='new'?'create':'join',code,name:'Test',password})));clients.push(client);
    return client;
  };
  const receive=async(ws,match)=>{
    for(;;){
      const [raw]=await once(ws,'message');
      const message=JSON.parse(raw);
      if(match(message))return message;
    }
  };
  const join=async (code,password)=>{
    const socket=open(code,password);
    return {socket,...await receive(socket,m=>m.type==='welcome')};
  };
  const host=await join('new'), guest=await join(host.code), other=await join('new');
  assert.notEqual(host.id,guest.id);assert.notEqual(host.code,other.code);
  const list=()=>fetch(url+'/rooms').then(r=>r.json());
  const locked=await join('new','first-password');
  const details=(await list()).find(r=>r.code===locked.code);
  assert.equal(details.name,'Test');assert.equal(details.protected,true);
  assert.deepEqual(Object.keys(details).sort(),['code','count','host','locked','name','protected']);
  const denied=async(code,pass,reason)=>{
    const [status,message]=await once(open(code,pass),'close');
    assert.equal(status,4001);assert.equal(String(message),reason);
  };
  await denied(locked.code,'','Password required');
  await denied(locked.code,'bad','Wrong password');
  const friend=await join(locked.code,'first-password');
  const set=(player,action)=>player.socket.send(JSON.stringify(action));
  set(friend,{type:'lock',locked:true});await receive(friend.socket,m=>m.type==='denied');
  set(locked,{type:'lock',locked:true});await receive(friend.socket,m=>m.locked);
  await denied(locked.code,'first-password','Room locked');
  set(locked,{type:'lock',locked:false});await receive(friend.socket,m=>!m.locked);
  set(locked,{type:'password',password:'updated'});await receive(locked.socket,m=>m.type==='saved');
  await denied(locked.code,'first-password','Wrong password');
  await join(locked.code,'updated');
  locked.socket.close();await receive(friend.socket,m=>m.host===friend.id);
  set(friend,{type:'password',password:''});await receive(friend.socket,m=>!m.protected&&m.type==='frame');
  await join(locked.code);
  console.log('PASS: room list, password, lock, host permissions and transfer');
  const state=[392,5.52,.14,30,.3,.15,0,0xf30010,3,1];
  host.socket.send(JSON.stringify(state));
  guest.socket.send(JSON.stringify([380,1.84,0,0,0,0,1,-1,0,0]));
  const frame=await receive(guest.socket,m=>m.players?.length===2);
  assert.deepEqual(frame.players[0].slice(0,-1),[host.id,...state]);
  assert(frame.players[0].at(-1)>0);
  set(guest,{type:'settings',density:0,night:true,rain:true});
  await receive(guest.socket,m=>m.type==='denied');
  set(host,{type:'settings',density:85,night:true,rain:true});
  await receive(guest.socket,m=>m.settings?.density===85&&m.settings.night&&m.settings.rain);
  const cars=[[3,0,1,1,302,5.52,0,0,1,20,.3]];
  set(host,{type:'traffic',cars});
  assert.deepEqual((await receive(guest.socket,m=>m.type==='traffic')).cars,cars);
  console.log('PASS: driver latency, ghost flag, host settings and traffic relay');
  assert.equal((await receive(other.socket,m=>m.type==='frame')).players.length,0);
  for(let i=0;i<6;i++)await join(host.code);
  assert.equal((await once(open(host.code),'close'))[0],4001);
  const bad=once(guest.socket,'close');
  guest.socket.send(JSON.stringify([392,1,0,0,0,0,0,0,999]));
  assert.equal((await bad)[0],4002);
  const replacement=await join(host.code);
  assert.equal(replacement.id,guest.id);
  assert.equal((await fetch(url+'/server.mjs')).status,404);
  for(const path of ['/','/assets/game.js','/assets/convoy.js','/model/convoy.glb'])
    assert.equal((await fetch(url+path,{method:'HEAD'})).status,200);
  console.log('PASS: hosting, room isolation, pose and paint sync, capacity, validation, reconnect');
} finally {
  clearTimeout(deadline);
  for(const ws of clients) ws.terminate();
  proc.kill();
}
