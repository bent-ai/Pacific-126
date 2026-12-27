import assert from "node:assert/strict";
import * as wx from "../public/assets/coast-weather.js";
const engine = {
  light: { sun: {}, dome: {} },
  driver: { cabin: {}, world: {} },
};
const f = {
  time: 0,
  s: 10,
  car: { acceleration: 8, throttle: 1, brake: 0 },
  speed: 0,
  light: 1,
};
wx.flags.pacRain.value = 1;
const g = wx.glass;
for (const rate of [30, 60, 120, 165]) {
  f.dt = 1 / rate;
  f.speed = 0;
  f.cut = true;
  function run(seconds, accel, locked = false) {
    for (let i = 0; i < Math.round(seconds * rate); i++) {
      f.time += f.dt;
      f.speed = Math.max(0, f.speed + accel * f.dt);
      if (!locked) f.s += f.speed * f.dt;
      wx.exterior(engine, f);
      f.cut = false;
    }
  }
  run(1, 0, true);
  assert.equal(g.pacMotion.value, 0);
  run(3, 6);
  assert.ok(g.pacFlow.value > 0.05);
  run(1, -8);
  assert.ok(g.pacFlow.value < -0.05);
  f.speed = 0.85;
  run(0.25, 0, true);
  const side = g.pacSide.value,
    front = g.pacFront.value;
  run(4, 0, true);
  assert.equal(g.pacSide.value, side);
  assert.ok(g.pacFront.value < front);
  assert.equal(g.pacMotion.value, 0);
  console.log(
    rate + " fps: acceleration, braking, blocked with full throttle OK",
  );
}
