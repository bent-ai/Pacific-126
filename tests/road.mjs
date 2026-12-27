import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import * as PacificWeather from '../public/assets/coast-weather.js';
import {mapGeometry, stationAt} from '../public/assets/convoy-map.js';
import {groupPlots} from '../public/assets/map-landscape.js';

// Isolate the real route, mesh generators and vehicle physics from the WebGL startup.
const code = readFileSync(new URL('../public/assets/game.js', import.meta.url), 'utf8')
  .replaceAll('\r', '');
const begin = code.indexOf('var rf = Object.defineProperty');
const end = code.lastIndexOf(',\n  n$ = document.querySelector');
assert(begin >= 0 && end > begin, 'Expected game definitions before the browser entry point');
const context = {
  PacificWeather, console, performance, URL, TextDecoder, TextEncoder, navigator: {},
  document: { createElement: () => ({ relList: { supports: () => true } }) },
  location: new URL('https://test.invalid/'),
};
context.self = context;
const { Route, Car, buildBridge, fillRoad, widths, columns, stride, chunk } = runInNewContext(
  code.slice(begin, end) + `;({
    Route: bZ, Car: iX, buildBridge: TT, fillRoad: hE,
    widths: { lip: cw, parapet: dw, guardrail: uw, shoulder: lw },
    columns: rE, stride: iE, chunk: eE
  })`, context, { filename: 'game.js' }
);

const route = new Route();
for (const [start,end] of [[0,route.length],[0,1050],[83000,84050],[6540,64580]]) {
  const {line,place}=mapGeometry(route,start,end,740,360);
  for(const plots of [route.districts.homes,route.districts.fields]) {
    const clusters=groupPlots(plots,line,55);
    const displayed=plots.filter(p=>p.s>=start&&p.s<=end);
    assert.equal(clusters.reduce((sum,c)=>sum+c.count,0),displayed.length);
    for(const c of clusters)assert(displayed.includes(c.plot));
  }
  for(let j=0;j<=1000;j++){
    const s=start+(end-start)*j/1000;
    assert(Math.abs(stationAt(line,...place(s))-s)<.001);
  }
  if (start===0 && end===route.length) {
    const bends=line.slice(1,-1).map((p,i)=>Math.abs(line[i].y-2*p.y+line[i+2].y));
    assert(Math.max(...bends)<.25);
  }
}
console.log('PASS: smooth overview, marker alignment and 4,004 click-to-distance round trips');
console.log('PASS: real plot locations across zoom levels:',route.districts.homes.length,'homes and',route.districts.fields.length,'fields');
const car = new Car(route);
assert.equal(route.length, 126000);
assert.equal(route.bridges.length, 5);
const lanes = [-5.52, -1.84, 1.84, 5.52];
for (const x of [...lanes, -7.36, -3.68, 0, 3.68, 7.36]) assert(columns.includes(x));
assert(widths.lip > 7.36 && widths.parapet > widths.lip);
assert(widths.guardrail > widths.parapet && widths.shoulder > widths.guardrail);
for (let s = 0; s <= route.length; s++) {
  for (const side of [-1, 1]) {
    const clearance = route.clearance(s, side);
    assert(clearance >= widths.parapet && clearance <= widths.shoulder);
    const edge = side * 7.36;
    assert(route.cross(s, edge).y <= route.point(s, edge).y, 'Terrain intersects the edge line at ' + s);
  }
}
console.log('PASS: both edges and barriers at every metre of the 126 km route');

const row = columns.length * stride;
const data = { array: new Float32Array(row * (chunk + 1)) };
const mesh = { position: route.point(0) };
for (let index = 0; index <= Math.floor(route.length / chunk); index++) {
  fillRoad({ data, mesh }, index, route, 1);
  for (let i = 0; i < data.array.length; i += row) {
    let previous = -Infinity;
    for (let j = 0; j < columns.length; j++) {
      const offset = i + j * stride;
      const x = data.array[offset + 6];
      assert(Number.isFinite(data.array[offset] + data.array[offset + 1] + data.array[offset + 2]));
      assert(x > previous, 'Road surface folds back on itself in chunk ' + index);
      if (Math.abs(columns[j]) <= 7.36) assert(Math.abs(x - columns[j]) < 1e-5);
      previous = x;
    }
  }
}
console.log('PASS: all four lanes across every road chunk');

for (const bridge of route.bridges) {
  for (const station of [bridge.start, bridge.s, bridge.end]) {
    for (const lateral of lanes) {
      car.reset(station, lateral);
      car.step(1 / 120, { throttle: 0.5, steer: 0, brake: 0, handbrake: false });
      assert.equal(car.gravel, 0);
      assert(Math.abs(car.lateral - lateral) < 0.0001);
    }
    for (const side of [-1, 1]) {
      car.reset(station, side * (widths.parapet + 1));
      car._edge();
      assert(Math.abs(car.lateral) < widths.parapet && Math.abs(car.lateral) > 7.36);
    }
  }

  const generator = buildBridge(route, bridge, 2);
  let result;
  do { result = generator.next(); } while (!result.done);
  const position = result.value.geometry.getAttribute('position');
  assert(position.count > 0);
  for (let i = 0; i < position.count; i++) {
    assert(Number.isFinite(position.getX(i) + position.getY(i) + position.getZ(i)));
  }
  console.log('PASS:', bridge.name, 'geometry, traction and parapet collision');
}
