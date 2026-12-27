const TAU = 2 * Math.PI;
const precision = (x, units = 1000) => Math.round(x * units) / units;
const mix = (a, b, t) => a + (b - a) * t;
const integer = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;

// Exactly one compact row per vehicle. Shared by the relay and the browser.
// id, model, paint, direction, station, lateral, yaw, steering correction,
// wheel phase, longitudinal speed, brake
export function validTrafficSnapshot(rows) {
  if (!Array.isArray(rows) || rows.length > 80) return false;
  const ids = new Set();
  for (const row of rows) {
    if (!Array.isArray(row) || row.length !== 11 || !row.every(Number.isFinite)) return false;
    const [id, model, paint, dir, s, d, yaw, turn, spin, speed, brake] = row;
    if (!integer(id, 1, 2147483647) || ids.has(id) || !integer(model, 0, 19) ||
        !integer(paint, 0, 15) || Math.abs(dir) !== 1 || s < -3000 || s > 129000 ||
        Math.abs(d) > 12 || Math.abs(yaw) > 1 || Math.abs(turn) > 2 || spin < 0 ||
        spin > 6.284 || speed < 0 || speed > 130 || brake < 0 || brake > 1) return false;
    ids.add(id);
  }
  return true;
}

export function installTraffic(game, clock = () => performance.now()) {
  const traffic = game.traffic;
  let role = 'solo', density = 0, lastPack = clock(), lastSample = -Infinity;
  let graceUntil = 0;
  const frames = [], cars = new Map(), lane = [], lanes = [lane];
  const ghost = () => !!(game.paused || game.media?.active || game.media?.ghost);
  const adapter = traffic.convoy = {
    get guest() { return role === 'guest'; },
    get hostGhost() { return role === 'host' && ghost(); },
    get grace() { return !!game.arrivalBlocked || (role !== 'solo' && (ghost() || clock() < graceUntil)); },
    drivers: [],
    guestLanes
  };

  function clear() {
    cars.clear();
    lane.length = frames.length = 0;
    lastSample = -Infinity;
  }

  function setMode(next, amount = 0) {
    if (role === next && amount === density) return;
    role = next;
    density = amount;
    clear();
    lastPack = clock();
    graceUntil = lastPack + 600;
  }

  // Compute player bounds once per network frame, not at every physics step.
  function setDrivers(peers) {
    adapter.drivers.length=0;
    if(role!=='host')return;
    for(const {last:p} of peers){
      if(p.ghost)continue;
      const a=Math.abs(Math.cos(p.yaw)), b=Math.abs(Math.sin(p.yaw));
      adapter.drivers.push({s:p.s,lateral:p.lateral,halfLength:2.5*a+.93*b,
        halfWidth:.93*a+2.5*b,velocity:p.paused?0:p.speed*Math.cos(p.yaw)});
    }
  }

  function advance() {
    if (role !== 'host' || !density) return;
    const now = clock();
    if (adapter.hostGhost) {
      // A paused car remains a stationary obstacle. A media ghost does not.
      // A car returning from the map has already claimed a landing space.
      // Let following traffic brake while contact is still disabled.
      const media = game.media?.active || (game.media?.ghost && !game.arrivalBlocked);
      const driver = {s:game.car.s, lateral:media?100:game.car.lateral, yaw:game.car.yaw, speed:0};
      const dt = Math.min(.75, Math.max(0, now - lastPack) * .001);
      const count = Math.ceil(dt * 120);
      for (let i = 0; i < count; i++) traffic.step(dt / count, driver, density, true);
      graceUntil = now + 600;
    }
    lastPack = now;
  }

  function pack() {
    if(role!=='host'||!density)return [];
    advance();
    const distance = v => Math.abs(v.s - game.car.s);
    // Use the active simulation including its lookahead so nearby guests
    // can turn corners or overtake without waiting for a new car to spawn.
    const active = traffic._lanes.flat().filter(c => c.s >= -3000 && c.s <= 129000);
    if (active.length > 80) active.sort((a, b) => distance(a) - distance(b));
    return active.slice(0, 80).map(c => [
      c.record.id, c.record.model, c.record.paint, c.direction, precision(c.s),
      precision(c.lateral), precision(c.yaw, 10000), precision(c.turn, 10000),
      precision(c.spin % TAU), precision(c.speed, 100), precision(c.brake, 100)
    ]);
  }

  function receive(rows) {
    if (role !== 'guest' || !validTrafficSnapshot(rows)) return false;
    const at = clock();
    if (!density || !rows.length) { clear(); return true; }
    if (ghost()) graceUntil = at + 600;
    if (!frames.length || at - frames.at(-1).at > 600) {
      clear();
      graceUntil = at + 600;
    }
    frames.push({at, rows: new Map(rows.map(row => [row[0], row]))});
    if (frames.length > 6) frames.shift();
    return true;
  }

  function guestLanes() {
    const now = clock();
    if (!frames.length || now - frames.at(-1).at > 1200) {
      if (frames.length) clear();
      return lanes;
    }
    if (now - lastSample < 2) return lanes;
    lastSample = now;
    // A little more than one 150 ms packet interval absorbs arrival jitter.
    const target = now - 175;
    while (frames.length > 1 && frames[1].at <= target) frames.shift();
    const a = frames[0], b = frames[1] || a;
    const t = a === b ? 0 : Math.max(0, Math.min(1, (target - a.at) / (b.at - a.at)));
    lane.length = 0;
    for (const id of cars.keys()) if (!a.rows.has(id)) cars.delete(id);
    for (const row of a.rows.values()) {
      const [id, model, paint, direction, s, lateral, yaw, turn, spin, speed, brake] = row;
      let next = b.rows.get(id);
      // A host teleport may reuse serial numbers. Never interpolate a jump.
      if (!next || next[1] !== model || next[2] !== paint || next[3] !== direction ||
          Math.abs(next[4] - s) > 55 || Math.abs(next[5] - lateral) > 2) next = row;
      const spec = traffic.fleet[model];
      if (!spec) continue;
      let c = cars.get(id);
      if (!c || c.record.model !== model || c.record.paint !== paint || c.direction !== direction) {
        const {category, length, width, wheelRadius, wheelbase} = spec;
        const bodyWidth = spec.bodyWidth || width;
        const front = spec.frontExtent || length / 2, rear = spec.rearExtent || length / 2;
        const record = {id, model, paint, direction, category, length, width, bodyWidth,
          frontExtent: front, rearExtent: rear, wheelRadius};
        c = {record, direction, wheelbase, width, bodyWidth, front, rear, far: 640,
          rearView: 350, pullOver: 0, evade: 0, lane: Math.abs(lateral) > 3.68 ? 1 : 0};
        cars.set(id, c);
      }
      c.s = c.lastS = mix(s, next[4], t);
      c.lateral = c.lastD = mix(lateral, next[5], t);
      c.yaw = c.lastYaw = mix(yaw, next[6], t);
      c.turn = c.lastTurn = mix(turn, next[7], t);
      // Wheel rotation may span several revolutions in one packet.
      const delta = next[8] - spin;
      const expected = direction * (next[4] - s) / c.record.wheelRadius;
      c.spin = c.lastSpin = spin + (delta + TAU * Math.round((expected - delta) / TAU)) * t;
      c.speed = c.lastSpeed = mix(speed, next[9], t);
      c.brake = c.lastBrake = mix(brake, next[10], t);
      c.cross = direction * c.speed * Math.sin(c.yaw);
      lane.push(c);
    }
    return lanes;
  }
  return {setMode, pack, receive, setDrivers, advance};
}
