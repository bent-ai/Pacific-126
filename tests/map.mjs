import assert from 'node:assert/strict';
import {captureDrive, findLanding, land, overlaps} from '../public/assets/convoy-landing.js';
import {pinPoint} from '../public/assets/convoy-map.js';

const road = 126000;
for (const s of [-10, 0, 12, 46380, 125997, 126000]) {
  for (const lateral of [1.84, 5.52, 3.68, -1.84]) {
    const target = {s, lateral, speed:52, yaw:0};
    const blockers = [];
    for (let i = 0; i < 7; i++) {
      const spot = findLanding(target, blockers, road);
      if (!spot) break;
      assert(spot.s >= 0 && spot.s <= road - 8);
      assert([1.84, 5.52].includes(spot.lateral));
      assert(!overlaps(spot.s, spot.lateral, target));
      for (const b of blockers) assert(!overlaps(spot.s, spot.lateral, b));
      blockers.push(spot);
    }
    assert(blockers.length > 0);
  }
}
const target = {s:8912, lateral:1.84, speed:32};
assert.deepEqual(findLanding(target, [], road), {s:8912, lateral:5.52});
const truck = {s:8904, lateral:5.52, speed:40, front:4, rear:5, width:2.4};
const next = findLanding(target, [truck], road);
assert(!overlaps(next.s, next.lateral, truck));
assert(!overlaps(next.s, next.lateral, target));
const queue = [];
for(let i=-5;i<=5;i++)for(const lateral of [1.84,5.52])queue.push({s:target.s+i*9,lateral});
assert.equal(findLanding(target, queue, road),null);

const car = {speed:54, gear:6, manual:true, rpm:7000, wheelRpm:1000, distance:312, wheelRotation:1,
  reset(s,lateral){Object.assign(this,{s,lateral,speed:0,gear:1,manual:false,rpm:950,yaw:0})}};
const before = captureDrive(car);
const noop = () => {};
land({car,pose:{reset:noop},engine:{driver:{reset:noop},light:{refresh:noop},film:{}},
  controls:{clear:noop,centre:noop},redraw:noop}, next, before);
assert.deepEqual(captureDrive(car),before);
assert.equal(car.s,next.s);

for (const [w,h] of [[685,400],[433,222],[320,184]]) {
  for (const x of [w*.14, w/2, w*.86]) {
    const used = [];
    for (let i=0;i<8;i++) {
      const [a,b] = pinPoint(x,h/2,used,w,h);
      assert(a>=20 && b>=20 && a<=w-20 && b<=h-20);
      assert(used.every(([u,v])=>Math.hypot(a-u,b-v)>=40));
      used.push([a,b]);
    }
  }
}
console.log('PASS: landing clearance, moving traffic, course boundaries, blocked lanes, retained speed/gear, eight map labels');
