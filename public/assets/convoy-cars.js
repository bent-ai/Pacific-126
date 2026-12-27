import {flags} from './coast-weather.js?v=7';

import {detailGT3} from './convoy-detail.js';
import {applyPaint} from './paint.js';

export const CAR_COLORS = [
  '#ffce36', '#ff523e', '#43b6ff', '#71e9a6',
  '#c497ff', '#ff8f47', '#e6eef6', '#ff7da0'
];

// One alpha mask for the floor pan and the four tire contact patches.
function makeShadow(T) {
  const pixels = new Uint8Array(64 * 128 * 4);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 64; x++) {
      const dx = Math.abs(x - 31.5) * 3 / 64;
      const dz = Math.abs(y - 63.5) * 5.6 / 128;
      const floor = .78 * Math.exp(-((dx / 1.04) ** 4 + (dz / 2.22) ** 6));
      const tire = Math.exp(-(((dx - .79) / .19) ** 2 + ((dz - 1.23) / .33) ** 2));
      pixels[4 * (64 * y + x) + 3] = Math.round(255 * Math.max(floor, tire));
    }
  }
  const texture = new T.DataTexture(pixels, 64, 128);
  texture.minFilter = texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  const shadow = new T.Mesh(new T.PlaneGeometry(3, 5.6), new T.MeshBasicMaterial({
    map: texture, transparent: true, depthWrite: false, polygonOffset: true,
    polygonOffsetFactor: -1, polygonOffsetUnits: -1
  }));
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = .018;
  return shadow;
}

// Keep a visible silhouette when the optional exterior asset is unavailable.
function makeProxy(T) {
  const car = new T.Group();
  const box = (name, color, w, h, d, x, y, z) => {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshStandardMaterial({color}));
    mesh.name = 'Near' + name;
    if (name === 'Paint') {
      const count = mesh.geometry.attributes.position.count;
      mesh.geometry.setAttribute('color', new T.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    }
    mesh.position.set(x, y, z);
    car.add(mesh);
  };
  box('Paint', 0xffffff, 1.8, .58, 4.36, 0, .49, 0);
  box('Window', 0x19232d, 1.51, .48, 2.07, 0, 1, .17);
  box('Brake', 0x9e1111, 1.49, .065, .035, 0, .69, 2.18);
  box('Light', 0xfff7d9, 1.43, .06, .035, 0, .55, -2.18);
  const tire = new T.CylinderGeometry(.35, .35, .29, 16).rotateZ(Math.PI / 2);
  const rubber = new T.MeshStandardMaterial({color: 0x141414});
  for (const x of [-.8, .8]) for (const z of [-1.23, 1.23]) {
    const wheel = new T.Mesh(tire, rubber);
    wheel.name = 'NearWheel' + (z < 0 ? 'F' : 'R') + (x < 0 ? 'L' : 'R');
    wheel.position.set(x, .35, z);
    car.add(wheel);
  }
  return car;
}

export function createCars(engine, loadGLB) {
  const {scene, route, ctx: {THREE: T}} = engine;
  const pool = new Map();
  const front = new T.Vector3(), rear = new T.Vector3();
  let shadow, proxy, template, loading;

  function install(car, source) {
    if (car.shell) {
      car.root.remove(car.shell);
      for (const material of car.partMaterials.values()) material.dispose();
    }
    // Cloning the model shares materials by default. Isolate each driver's
    // opacity without duplicating geometry, textures or the paint shader.
    car.partMaterials = new Map();
    car.shell = source.clone(true);
    car.root.add(car.shell);
    car.levels = ['Near', 'Far'].map(prefix => {
      const parts = car.shell.children.filter(mesh => mesh.name.startsWith(prefix));
      const wheels = [];
      for (const mesh of parts) {
        const type = mesh.name.slice(prefix.length);
        mesh.receiveShadow = true;
        if (type === 'Paint') mesh.material = car.paint;
        else if (type === 'Brake') mesh.material = car.tail;
        else if (type === 'Light') mesh.material = car.head;
        else {
          const original = mesh.material;
          if (!car.partMaterials.has(original)) car.partMaterials.set(original, original.clone());
          mesh.material = car.partMaterials.get(original);
        }
        if (type.startsWith('Wheel')) wheels.push({mesh, steering: type.startsWith('WheelF')});
      }
      return {parts, wheels};
    });
    if (source !== proxy) detailGT3(T, car.shell);
    car.surfaces = [car.paint, car.head, car.tail, ...car.partMaterials.values()]
      .map(material => ({material, lens: material.name === 'Lens', solidSide: material === car.paint || material === car.head || material === car.tail
        ? T.DoubleSide : material.side}));
    car.lastAlpha = null;
    car.far = null;
    car.color = null;
    car.reflection = null;
  }

  function spawn(id) {
    const root = new T.Group();
    root.name = 'Convoy GT3 ' + id;
    shadow ??= makeShadow(T);
    const patch = shadow.clone();
    patch.material = shadow.material.clone();
    root.add(patch);
    const car = {
      root, patch,
      defaultColor: parseInt(CAR_COLORS[id - 1].slice(1), 16),
      paint: new T.MeshStandardMaterial({
        name: 'Paint', color: CAR_COLORS[id - 1], vertexColors: true, roughness: .25, metalness: .18, side: T.DoubleSide
      }),
      tail: new T.MeshStandardMaterial({color: 0xb61209, emissive: 0xff1003, side: T.DoubleSide}),
      head: new T.MeshStandardMaterial({color: 0xfff3dc, emissive: 0xfff3dc, side: T.DoubleSide})
    };
    install(car, template ?? (proxy ??= makeProxy(T)));
    scene.add(root);
    pool.set(id, car);
    return car;
  }

  function fadeGhost(car, ghost, now) {
    const target = ghost ? 1 : 0;
    // Handle a new driver taking an old slot without inheriting its fade.
    if (!car.wasVisible) car.ghost = target;
    const step = Math.max(0, now - (car.lastUpdate ?? now)) / 330;
    car.lastUpdate = now;
    if (car.ghost !== target) car.ghost += Math.sign(target - car.ghost) * Math.min(step, Math.abs(target - car.ghost));
    const f = car.ghost * car.ghost * (3 - 2 * car.ghost);
    const alpha = 1 - .7 * f;
    if (car.lastAlpha === alpha) return;
    car.lastAlpha = alpha;
    const translucent = f > 0;
    for (const {material, solidSide, lens} of car.surfaces) {
      if (lens) { material.opacity = alpha * .15; continue; }
      material.opacity = alpha;
      if (material.transparent === translucent) continue;
      material.transparent = translucent;
      material.depthWrite = !translucent;
      // Avoid stacking front and rear surfaces of the same body panel.
      material.side = translucent ? T.FrontSide : solidSide;
      material.needsUpdate = true;
    }
    car.patch.material.opacity = alpha;
    car.paint.emissive.setRGB(.025 * f, .13 * f, .26 * f);
  }

  function place(car, state, distance, now) {
    const {s, lateral, yaw, steer, spin, brake} = state;
    const color = state.style?.[0] ?? car.defaultColor;
    const skin = state.style?.[1] ?? 0;
    if (car.color !== color || car.skin !== skin) {
      applyPaint(car.shell, [color, skin]);
      car.color = color;
      car.skin = skin;
    }
    fadeGhost(car, state.ghost, now);
    const {heading, grade, bank} = route.at(s);
    const cos = Math.cos(yaw), sin = Math.sin(yaw);
    // Match the local car's yaw convention and sample the road under both axles.
    route.point(s, lateral, 0, car.root.position);
    route.point(s + 1.2285*cos, lateral + 1.2285*sin, 0, front);
    route.point(s - 1.2285*cos, lateral - 1.2285*sin, 0, rear);
    car.root.position.y = (front.y + rear.y) / 2;
    const pitch = Math.atan2(front.y - rear.y, Math.hypot(front.x - rear.x, front.z - rear.z));
    car.root.rotation.set(pitch, -heading - yaw, Math.atan(bank*cos - grade*sin), 'YXZ');
    car.root.visible = true;

    const far = !!template && distance > (car.far ? 52 : 62);
    if (car.far !== far) {
      car.far = far;
      for (const mesh of car.levels[0].parts) mesh.visible = !far;
      for (const mesh of car.levels[1].parts) mesh.visible = far;
    }
    for (const {mesh, steering} of car.levels[+far].wheels) {
      mesh.rotation.set(-spin, steering ? -steer : 0, 0, 'YXZ');
    }
    const night = flags.pacNight.value;
    const reflection = night ? .015 : flags.pacRain.value ? .14 : .3;
    if (reflection !== car.reflection && scene.environment) {
      for (const mesh of car.shell.children) {
        mesh.material.envMap = scene.environment;
        mesh.material.envMapIntensity = reflection;
      }
      car.reflection = reflection;
    }
    car.tail.emissiveIntensity = .18 + .38 * night + Math.min(1, brake * 5) * 3;
    car.head.emissiveIntensity = 1.25 + 3.8 * night + .65 * flags.pacRain.value;
  }

  return function update(players) {
    const now = performance.now();
    for (const car of pool.values()) {
      car.wasVisible = car.root.visible;
      car.root.visible = false;
    }
    const local = engine.frame;
    for (const state of players) {
      const distance = Math.abs(state.s - local.s);
      // Prevent the remote shell from clipping through the driver's seat on overlap.
      if (distance > 650 || (distance < 2.55 && Math.abs(state.lateral - local.lateral) < 1.28)) continue;
      if (!loading) {
        loading = Promise.resolve().then(() => loadGLB('./model/convoy.glb')).then(({scene}) => {
          template = scene;
          for (const car of pool.values()) install(car, template);
        }).catch(error => console.warn('Using simplified convoy cars', error));
      }
      place(pool.get(state.id) ?? spawn(state.id), state, distance, now);
    }
  };
}
