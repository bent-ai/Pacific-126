const night = {value:0}, rain = {value:0};
export const flags = {pacNight: night, pacRain: rain};
export const glass = {...flags, pacTime:{value:0}, pacMotion:{value:0}, pacFlow:{value:0}, pacFront:{value:0}, pacSide:{value:0}, pacWind:{value:0}};
export const film = {...glass, pacUnproject:{value:null}, pacCockpit:{value:null}};
export const grip = () => rain.value ? .84 : 1;

export function bind(game, config, save) {
  const engine = game.engine;
  const nightSwitch = document.getElementById('driveNight');
  const rainSwitch = document.getElementById('driveRain');
  const daylight = document.getElementById('daylight');
  const baseClock = engine.frame.clockStart;
  function apply(event) {
    config.night = nightSwitch.checked;
    config.rain = rainSwitch.checked;
    night.value = Number(config.night);
    rain.value = Number(config.rain);
    daylight.disabled = config.night;
    engine.frame.clockStart = config.night ? 1320 : baseClock;
    engine.film.reset = true;
    engine.light.refresh();
    if (event) save();
    game.redraw();
  }
  nightSwitch.checked = config.night;
  rainSwitch.checked = config.rain;
  nightSwitch.onchange = rainSwitch.onchange = apply;
  game.setRoomWeather = (isNight, isRain) => {
    const saved = [config.night, config.rain];
    nightSwitch.checked=isNight;
    rainSwitch.checked=isRain;
    apply();
    [config.night, config.rain]=saved;
  };
  apply();
}

export function exterior(engine, frame) {
  advanceWater(frame);
  glass.pacTime.value = frame.time;
  film.pacCockpit.value = engine.driver.cabin.matrixWorld;
  film.pacUnproject.value = engine.driver.world.projectionMatrixInverse;
  if (night.value || rain.value) {
    engine.light.sun.intensity *= night.value ? .055 : .13;
    engine.light.dome.intensity *= night.value ? .62 : 1.08;
    frame.light *= night.value ? .045 : .36;
  }
}
function createCabinRig(engine) {
  const {PointLight, SpotLight, Matrix4, Vector3} = engine.ctx.THREE;
  const passing = new SpotLight(0xfff4df,0,62,.45,.24,2);
  passing.position.set(0,.74,-10);
  passing.target.position.set(0,.89,-.10);
  passing.castShadow = true;
  passing.shadow.mapSize.setScalar(engine.quality===0 ? 256 : 512);
  passing.shadow.autoUpdate = false;
  passing.shadow.needsUpdate = true;
  passing.shadow.bias = -.000012;
  passing.shadow.normalBias = .002;
  passing.shadow.radius = 1.5;
  // The glazing is transparent to the shadow camera. The shell, pillars,
  // doors, seats and dashboard use their real depth to block the beam.
  engine.cabin.traverse(mesh => {
    if (!mesh.isMesh || !mesh.castShadow) return;
    for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (!mat.transparent) mat.shadowSide = engine.ctx.THREE.DoubleSide;
    }
  });
  const gauges = new PointLight(0xd1dded,0,.82,2);
  passing.name = 'Traffic light through cockpit glass';
  gauges.name = 'Instrument backlight spill';
  gauges.position.set(-.34,.868,-.36);
  engine.cabin.add(passing,passing.target,gauges);
  return {
    passing,gauges,inverse:new Matrix4(),point:new Vector3(),target:new Vector3(),
    sunTint:engine.cabinLight.sun.color.clone(),
    skyTint:engine.cabinLight.dome.color.clone(),
    floorTint:engine.cabinLight.dome.groundColor.clone(),
    bounceTint:engine.cabinLight.bounce.color.clone()
  };
}

// Use the actual position and heading of the nearest visible light source.
// The road is in world coordinates. The cabin is rendered in vehicle coordinates.
function illuminatePassingTraffic(engine,rig) {
  const {passing,point,target,inverse} = rig;
  const frame = engine.frame;
  inverse.copy(engine.driver.pose).invert();
  aimTrafficLights(frame,rig);
  let peak = 0;
  let tail = false;
  for (const car of frame.traffic) {
    if (car.distance > 59 || car.alpha <= 0) continue;
    const ahead = car.s > frame.s;
    const headlights = car.direction < 0 ? ahead : !ahead;
    if (!headlights && !ahead) continue;
    const dx = Math.sin(car.heading), dz = -Math.cos(car.heading);
    const offset = headlights ? car.frontExtent : -car.rearExtent;
    const x = car.x+offset*dx, y = car.y + .74, z = car.z + offset*dz;
    const eye = engine.driver.origin;
    const vx=eye.x-x, vz=eye.z-z;
    const range=Math.hypot(vx,vz);
    const angle=(vx*dx+vz*dz)*(headlights?1:-1)/Math.max(.01,range);
    const beam=Math.max(0,Math.min(1,(angle-.21)/.70));
    const vertical=Math.abs((eye.y+1-y)/Math.max(1,range) - car.grade*(headlights?1:-1));
    const alignment=Math.max(0,1-Math.max(0,vertical-.065)*8);
    const power=headlights ? (night.value ? 10 : rain.value ? 5 : .1) : (night.value ? .23 : 0)+2.4*car.brake;
    const intensity=car.alpha*beam*alignment*power*(ahead?1:.22);
    const rank=intensity/(range*range+2.5);
    if (rank<=peak || range<1.55) continue;
    peak=rank;
    point.set(x,y,z).applyMatrix4(inverse);
    target.copy(point);
    tail=!headlights;
  }
  if (peak > 0) {
    passing.position.copy(target);
    const distance=target.distanceTo(passing.target.position);
    passing.angle=Math.min(1.35,Math.atan2(2.48,Math.max(.25,distance-1.25)));
    passing.shadow.camera.near=Math.max(.08,distance-2.65);
    passing.shadow.camera.updateProjectionMatrix();
    passing.shadow.needsUpdate=true;
    passing.color.setHex(tail?0xff2a14:0xf3f2ee);
  }
  if (!peak) { passing.intensity=0; return; }
  const wanted=Math.min(.34,peak)*Math.max(1,target.lengthSq());
  passing.intensity += (wanted-passing.intensity)*(frame.cut || !frame.dt ? 1 : 1-Math.exp(-frame.dt*24));
}

export function interior(engine) {
  const {sun,dome,bounce} = engine.cabinLight;
  const rig=engine.windowRig ??= createCabinRig(engine);
  const sky = engine.light.dome, direct = engine.light.sun;
  const overcast=rain.value, dark=night.value;
  const skyLevel = Math.max(.04,engine.frame.cloudLight ?? 1);
  const shade=.74+.26*skyLevel;
  const skyTransmission = dark ? (overcast?.035:.054) : overcast?.17:.34;
  const irradiance = sky.intensity * skyTransmission * shade;
  const sunTransmission = dark ? (overcast?.009:.103) : overcast?.55:.94;
  sun.color.copy(rig.sunTint);
  dome.color.copy(rig.skyTint);
  dome.groundColor.copy(rig.floorTint);
  bounce.color.copy(rig.bounceTint);
  if (dark) {
    sun.color.setHex(0xd3d9e0);
    dome.color.setHex(0xc1c9d2);
    dome.groundColor.setHex(0x87898c);
    bounce.color.setHex(overcast ? 0xb8bac0 : 0xcacbd0);
  } else if (overcast) {
    dome.color.copy(sky.color);
    bounce.color.setHex(0xc5d4de);
  }
  sun.intensity=direct.intensity*sunTransmission;
  dome.intensity=irradiance;
  bounce.intensity=irradiance*(dark?.55:overcast?.80:1.16);
  // The interior probe is assigned directly to the materials. Scene-wide
  // environmentIntensity alone cannot change their reflection strength.
  const incident = irradiance*1.62 + direct.intensity*sunTransmission*.071;
  // Night adaptation preserves contours in the dark without lifting emissive displays.
  const reflected = Math.min(1.08,dark ? Math.sqrt(incident) : incident);
  engine.cabin.environmentIntensity=.38*reflected;
  for (const material of engine.glass.materials.keys()) material.envMapIntensity=.33*reflected;
  rig.gauges.intensity=dark ? .0062 : .00023;
  illuminatePassingTraffic(engine,rig);
}

const flow = {front:0, side:0, wind:0, frontVelocity:0, sideVelocity:0,
  sampleS:null, sampleTime:0, velocity:0, accel:0};
function advanceWater(frame) {
  const dt = Math.min(.1, Math.max(0,frame.dt || 0));
  if (!rain.value || frame.cut || flow.sampleS === null || frame.time < flow.sampleTime) {
    flow.frontVelocity = flow.sideVelocity = flow.accel = 0;
    flow.sampleS = rain.value ? frame.s : null;
    flow.sampleTime = frame.time;
    flow.velocity = rain.value ? frame.speed || 0 : 0;
    if (!rain.value) return;
  }
  // Measure completed motion after collision resolution. Average over several
  // physics ticks so contact jitter cannot act like continuous acceleration.
  const elapsed = frame.time - flow.sampleTime;
  if (elapsed >= .05) {
    const distance = frame.s - flow.sampleS;
    const measured = distance / elapsed;
    const previous = flow.velocity;
    flow.sampleS = frame.s;
    flow.sampleTime = frame.time;
    if (Math.abs(measured) < .38 || Math.abs(measured)>130 || elapsed>.35) {
      flow.velocity = flow.accel = 0;
    } else {
      flow.velocity += (measured - previous)*(1 - Math.exp(-elapsed*16));
      flow.accel = Math.max(-1,Math.min(1,(flow.velocity-previous)/(8*elapsed)));
    }
  }
  const stopped = Math.abs(frame.speed)<.25 || Math.abs(flow.velocity)<.38;
  if (stopped) {
    flow.accel=0;
    flow.frontVelocity=-.013;
    flow.sideVelocity=0;
  }
  const v = stopped ? 0 : flow.velocity;
  const air = Math.tanh(v*Math.abs(v)/1050);
  const accel = flow.accel*Math.min(1,Math.abs(v)/2.25);
  const response = 1 - Math.exp(-dt*7);
  const push = accel*.22;
  flow.frontVelocity += (.112*air + push - .013 - flow.frontVelocity)*response;
  flow.sideVelocity += (.156*air + 1.21*push - flow.sideVelocity)*response;
  flow.front += flow.frontVelocity * dt;
  flow.side += flow.sideVelocity * dt;
  flow.wind += (1 + .65*Math.abs(air) + .24*accel)*dt;
  glass.pacMotion.value = Math.min(1, Math.abs(v)/55);
  glass.pacFront.value = flow.front;
  glass.pacSide.value = flow.side;
  glass.pacFlow.value = flow.frontVelocity;
  glass.pacWind.value = flow.wind;
}

const origins = new Float32Array(16);
const directions = new Float32Array(16);
film.pacOrigins = {value:origins};
film.pacDirections = {value:directions};

function aimTrafficLights(frame,rig) {
  origins.fill(0);
  if (!night.value) return;
  const {point,inverse} = rig;
  let count = 0;
  for (const car of frame.traffic) {
    const gap=car.s-frame.s;
    if (gap < -14 || gap > 145 || car.alpha<.01) continue;
    const nearest=Math.abs(gap);
    let slot=count;
    if (count === 4) {
      slot=0;
      for (let i=1;i<4;i++) if (directions[i*4+3]>directions[slot*4+3]) slot=i;
      if (nearest>=directions[slot*4+3]) continue;
    } else count++;
    const j=slot*4;
    const fx=Math.sin(car.heading), fz=-Math.cos(car.heading);
    point.set(car.x+fx*car.frontExtent,car.y+.67+car.grade*car.frontExtent,car.z+fz*car.frontExtent).applyMatrix4(inverse);
    point.toArray(origins,j);
    origins[j+3]=car.alpha*Math.min(1,(145-gap)/40,(gap+14)/12);
    point.set(fx,car.grade,fz).transformDirection(inverse).toArray(directions,j);
    directions[j+3]=nearest;
  }
}
