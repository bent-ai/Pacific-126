import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {gunzipSync} from 'node:zlib';
const root=new URL('../public/',import.meta.url);
const {installTraffic,validTrafficSnapshot}=await import(new URL('assets/convoy-traffic.js',root));
const PacificWeather=await import(new URL('assets/coast-weather.js',root));
const code=readFileSync(new URL('assets/game.js',root),'utf8').replaceAll('\r','');
const context = { PacificWeather, console, performance, URL, TextDecoder, TextEncoder, navigator: {},
  document: { createElement: () => ({ relList: { supports: () => true } }) },
  location: new URL('https://test.invalid/'),
};
context.self=context;
const {Route, Car, Traffic}=runInNewContext(code.slice(code.indexOf('var rf = Object.defineProperty'),code.lastIndexOf(',\n  n$ = document.querySelector'))+';({Route:bZ,Car:iX,Traffic:wX})',context);
const route=new Route();
const raw=gunzipSync(readFileSync(new URL('traffic/v1/fleet.bin',root)));
const fleet=JSON.parse(raw.subarray(4,4+raw.readUInt32LE(0)));
let now=0;
function init(role,density,s) {
 const car=new Car(route),traffic=new Traffic(route);
 car.reset(s);traffic.setFleet(fleet);
 const game={car,traffic,paused:false,media:{active:false}};
 const controller=installTraffic(game,()=>now);
 traffic.reset(car,role==='host'?density:0,555);
 controller.setMode(role,density);
 return {car,traffic,game,...controller};
}

for(const [index,offset] of [1.84,-1.84,5.52,-5.52].entries()){
  const direction=Math.sign(offset);
  for(const mode of ['solo','guest ahead','paused host','paused guest']){
    const host=init('host',.3,5000);
    const {car,traffic,game}=host;
    car.reset(5000,mode.includes('guest')?offset+direction*3.68:offset);
    if(mode==='solo')host.setMode('solo',.3);
    if(mode.includes('guest'))host.setDrivers([{last:{s:5000,lateral:offset,yaw:0,speed:0,paused:mode==='paused guest'}}]);
    game.paused=mode==='paused host';
    const lane=traffic._lanes[index];
    const npc=lane.find(x=>direction*(5000-x.s)>0);
    Object.assign(npc,{s:5000-direction*145,speed:24,cruise:24,preview:0});
    const other=traffic._lanes[index^1][2],otherStart=other.s;
    let firstBrake=0,peak=0;
    for(let i=0;i<2400;i++){
      now+=1000/120;
      if(game.paused)host.advance();else traffic.step(1/120,car);
      assert.equal(car.s,5000);
      assert.equal(car.speed,0);
      const distance=(5000-npc.s)*direction-npc.front-2.5;
      if(npc.brake>.2&&!firstBrake)firstBrake=distance;
      peak=Math.max(peak,-npc.acceleration);
      assert(distance>1.4,mode+' insufficient distance '+distance);
    }
    assert(firstBrake>42,mode+' late braking '+firstBrake);
    assert.equal(npc.speed,0);
    assert(peak<5,mode+' harsh braking '+peak);
    assert.notEqual(otherStart,other.s);
    assert((5000-npc.s)*direction-npc.front-2.5<5);
    host.setDrivers([]);
    car.lateral=offset-direction*3.68;
    for(let i=0;i<180;i++){
      now+=1000/120;
      if(game.paused)host.advance();else traffic.step(1/120,car);
    }
    assert(npc.speed>1,'Did not move after lane cleared');
  }
}
console.log('PASS: gradual stops, restart, pause and adjacent traffic, all four lanes');
const guest=init('guest',1,5000);
for(let i=0;i<14;i++){
  now+=150;
  guest.receive([[50,0,1,1,4996.8,1.84,0,0,0,20,0]]);
  guest.traffic.step(1/120,guest.car);
}
assert.equal(guest.car.s,5000);
assert.equal(guest.car.speed,0);
assert.equal(guest.car.impact,0);
console.log('PASS: delayed traffic cannot push a parked guest');
