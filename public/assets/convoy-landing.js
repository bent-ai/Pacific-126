// Road coordinates are metres. Only the two forward lanes are landing sites.
const inner = 1.84, outer = 5.52;

export function overlaps(s, lateral, car) {
  const a = Math.abs(Math.cos(car.yaw || 0)), b = Math.abs(Math.sin(car.yaw || 0));
  const halfLength = Math.max(car.front || 2.5, car.rear || 2.5);
  const halfWidth = (car.width || 2) / 2;
  if (Math.abs(lateral - car.lateral) > 1.38 + a * halfWidth + b * halfLength) return false;
  const clearance = 3.7 + a * halfLength + b * halfWidth;
  // Include the next fraction of a second of travel, in either direction.
  const moving = car.paused ? 0 : (car.speed || 0) * (car.direction || 1) * Math.cos(car.yaw || 0);
  const end = car.s + moving * .24;
  return s >= Math.min(car.s, end) - clearance && s <= Math.max(car.s, end) + clearance;
}

export function findLanding(target, obstacles, length) {
  return findRoadLanding(target.s, target.lateral > 3.68 ? inner : outer, [target, ...obstacles], length);
}

export function findRoadLanding(station, lane, obstacles, length) {
  if (!Number.isFinite(station)) return null;
  const [side, other] = lane > 3.68 ? [outer, inner] : [inner, outer];
  const near = Math.max(0, Math.min(length - 8, station));
  for (const offset of [0, -9, 9, -18, 18, -27, 27, -36, 36, -45, 45]) {
    const s = near + offset;
    if (s < 0 || s > length - 8) continue;
    for (const lateral of [side, other]) {
      if (!obstacles.some(car => overlaps(s, lateral, car)))
        return {s, lateral};
    }
  }
  return null;
}

export function captureDrive(car) {
  const {speed, gear, manual, rpm, wheelRpm, wheelRotation, distance} = car;
  return {speed, gear, manual, rpm, wheelRpm, wheelRotation, distance};
}

// Align to the new piece of road, clearing old steering, drift and suspension impulses.
export function land(game, spot, drive) {
  const {car, engine} = game;
  car.reset(spot.s, spot.lateral);
  if (drive) Object.assign(car, drive);
  game.pose.reset();
  engine.driver.reset();
  engine.light.refresh();
  engine.film.reset = true;
  game.done = false;
  game.controls.clear();
  game.controls.centre();
  game.redraw();
}
