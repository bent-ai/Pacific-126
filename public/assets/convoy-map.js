import {captureDrive} from './convoy-landing.js';
import {landscape} from './map-landscape.js';
import {flags} from './coast-weather.js?v=7';

const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const km = s => (Math.max(0, s) / 1000).toFixed(2) + ' km';
const distance = s => (s < 0 ? '−' : '+') + (Math.abs(s) < 1000 ? Math.round(Math.abs(s)) + ' m' : km(Math.abs(s)));
const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };

// Snap a map click to the nearest segment of the polyline actually drawn,
// then recover the distance along the road, including on tight bends.
export function stationAt(points, x, y) {
  let station = points[0].s, best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const a = points[i-1], b = points[i];
    const dx = b.x - a.x, dy = b.y - a.y;
    const t = clamp(((x-a.x)*dx + (y-a.y)*dy) / (dx*dx + dy*dy || 1), 0, 1);
    const d = (x-a.x-t*dx)**2 + (y-a.y-t*dy)**2;
    if (d < best) {
      best = d;
      station = a.s + t * (b.s - a.s);
    }
  }
  return station;
}

// Three centred moving averages suppress the sub-pixel turns of the
// overview without straightening the actual road in the simulation.
function smooth(values, radius) {
  const last = values.length - 1;
  let buffer = new Float64Array(values.length);
  for (let k = 0; k < 3; k++) {
    let sum = 0;
    for (let i = -radius; i <= radius; i++) sum += values[Math.max(0, i)];
    for (let i = 0; i <= last; i++) {
      buffer[i] = sum / (2 * radius + 1);
      sum += values[Math.min(last, i+radius+1)] - values[Math.max(0, i-radius)];
    }
    [values, buffer] = [buffer, values];
  }
  return values;
}

export function mapGeometry(route, start, end, width, height) {
  const count = 480, span = end - start, pad = Math.min(64, width * .145);
  const road = new Float64Array(count+1), coast = new Float64Array(count+1);
  for (let i = 0; i <= count; i++) {
    const p = route.at(start + span * i / count);
    road[i] = p.x;
    coast[i] = p.coast;
  }
  const zoom = clamp((span - 1050) / 30000, 0, 1);
  const radius = Math.round(5 + zoom * 7);
  const centre = smooth(road, radius), shore = smooth(coast, radius);
  const min = Math.min(...centre), max = Math.max(...centre);
  const cross = Math.min((width - 2*pad) / span * (1.4 + 3.6 * zoom), height * .36 / Math.max(1, max-min));
  const line = Array.from(centre, (v,i) => ({
    s:start + span * i / count,
    x:pad + (width-2*pad) * i / count,
    y:height * .51 + (v - (min+max)*.5) * cross,
    offset:Math.max(16, shore[i] * cross)
  }));
  // Use the exact displayed geometry for the pins, preview and click target.
  const place = s => {
    const n = clamp((s-start) * count / span, 0, count);
    const i = Math.min(count-1, Math.floor(n)), t = n-i;
    const a = line[i], b = line[i+1];
    return [a.x + t*(b.x-a.x), a.y + t*(b.y-a.y)];
  };
  return {line,place,pad};
}

// Orient the course left to right. Sample the same centreline, coastline and
// named sectors as the driving engine. A fitted view keeps the convoy in frame.
function chart(canvas, route, drivers, full, previous) {
  // In a room, the renderer uses the host's weather while config keeps
  // the driver's solo preferences. Follow the same flag as the headlights.
  const night = !!flags.pacNight.value;
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const output = canvas.getContext('2d');
  output.setTransform(ratio, 0, 0, ratio, 0, 0);
  const from = Math.min(...drivers.map(d => d.s)), to = Math.max(...drivers.map(d => d.s));
  const span = full ? route.length : Math.min(route.length, Math.max(1050, (to - from) * 1.25));
  const start = clamp((from + to - span) / 2, 0, route.length - span), end = start + span;
  // Keep the scenery separate so refreshing the players only redraws the
  // symbols when the map bounds are unchanged.
  if (previous && previous.night===night && previous.start===start && previous.end===end &&
      previous.width===width && previous.height===height && previous.ratio===ratio) {
    output.drawImage(previous.base,0,0,width,height);
    return previous;
  }
  const base = previous?.base || document.createElement('canvas');
  if (base.width!==pixelWidth || base.height!==pixelHeight) {
    base.width=pixelWidth;
    base.height=pixelHeight;
  }
  const ctx=base.getContext('2d');
  ctx.setTransform(ratio,0,0,ratio,0,0);
  const {line,place,pad} = mapGeometry(route, start, end, width, height);
  const path = new Path2D();
  for(const p of line)path.lineTo(p.x,p.y);
  const beacon=landscape(ctx,route,line,place,width,height,night);
  ctx.lineCap = ctx.lineJoin = 'round';
  const strokes = night
    ? [['#79969c',11], ['#081424',9], ['#ffac4444',7], ['#ffcc61',4]]
    : [['#f3f1cf',12], ['#25393c',9], ['#ffc33b',4.5]];
  for (const [color, weight] of strokes) {
    ctx.lineWidth = weight;
    ctx.strokeStyle = color;
    ctx.stroke(path);
  }
  for(const {s} of route.bridges) {
    if(s<start || s>end)continue;
    const [px,py]=place(s);
    const step=span/100;
    const [ax,ay]=place(s-step), [bx,by]=place(s+step);
    ctx.save();ctx.translate(px,py);ctx.rotate(Math.atan2(by-ay,bx-ax));
    for(const sign of [-1,1]) {
      ctx.fillStyle='#38484c';ctx.fillRect(-8,sign*5-1,16,2);
      if(night){ctx.shadowColor='#ffad43';ctx.shadowBlur=6*ratio}
      ctx.fillStyle=night?'#ffde90':'#fcf3dc';ctx.fillRect(-9,sign*5-1.8,3,3.6);ctx.fillRect(6,sign*5-1.8,3,3.6);
    }
    ctx.restore();
  }
  ctx.font = '600 12px system-ui';
  ctx.textAlign = 'center';
  const points = [{s:start}, ...route.sectors.filter(d => d.s > start && d.s < end), {s:end}];
  let lastLabel = -Infinity;
  for (const {s, name} of points) {
    const [px, py] = place(s);
    ctx.fillStyle = '#fff1b8';
    ctx.beginPath(); ctx.arc(px, py, name ? 2.2 : 4.5, 0, Math.PI*2); ctx.fill();
    if (px - lastLabel < 114 || (name && width - pad - px < 114) || height < 245) continue;
    lastLabel = px;
    ctx.fillStyle = night ? '#d0e6e3' : '#203f35';
    ctx.fillText(name || km(s), clamp(px, 42, width - 42), height - 19);
  }
  output.drawImage(base,0,0,width,height);
  return {ctx:output, base, ratio, place, width, height, start, end, line, night, beacon};
}

// Fan out overlapping labels, while each leader ends at the exact road position.
export function pinPoint(x, y, used, width, height, beacon) {
  const fit = (a,b) => [clamp(a, 23, width-23), clamp(b, 23, height-23)];
  const available = (a,b) => (!beacon || Math.hypot(a-beacon[0],b-beacon[1])>31) &&
    used.every(([u,v]) => Math.abs(u-a) >= 44 || Math.abs(v-b) >= 44);
  const offsets = beacon && Math.abs(x-beacon[0])<31
    ? [-48, 48, 0, -96, 96, -144, 144] : [0, -48, 48, -96, 96, -144, 144];
  const belowTitle = (a,b) => a >= (width < 500 ? 159 : 195) || b >= (height < 300 ? 72 : 95);
  for (const radius of [45, 88, 132]) {
    for (const dx of offsets) {
      for (const sign of [-1, 1]) {
        const [a,b] = fit(x + dx, y + sign * radius);
        if (belowTitle(a,b) && available(a,b)) return [a,b];
      }
    }
  }
  for(let b = height-23; b >= 23; b -= 44) {
    for(let a = 23; a <= width-23; a += 44) {
      if (belowTitle(a,b) && available(a,b)) return [a,b];
    }
  }
  return fit(x,y);
}

export function installMap(game, getDrivers, jump, colors) {
  document.body.insertAdjacentHTML('beforeend', `
    <dialog id="cvMap" aria-labelledby="cvMapTitle">
      <header>
        <div><small>PACIFIC 126</small><h2 id="cvMapTitle">Route map</h2></div>
        <div id="cvMapViews" role="group" aria-label="Map view">
          <button id="cvFit" aria-pressed="true">Convoy</button><button id="cvFull" aria-pressed="false">Full route</button>
        </div>
        <button id="cvMapClose" aria-label="Close map" autofocus>×</button>
      </header>
      <div class="cm-body">
        <section class="cm-plot" aria-label="Route positions">
          <canvas tabindex="0" role="slider" aria-label="Destination in kilometres. Use arrow keys to select and Enter to teleport."></canvas>
          <div class="cm-location"><strong></strong><span></span></div>
          <div id="cvDestination" hidden><b></b></div>
          <div id="cvPins"></div>
        </section>
        <aside><div class="cm-title"><b>Drivers</b><span></span></div><div id="cvMapRows"></div></aside>
        <aside id="cvStops" hidden><div class="cm-title"><b>Destinations</b><span>126 km</span></div><div></div></aside>
      </div>
      <footer><span id="cvMapHint" role="status"></span><button id="cvMapBack">Drive</button></footer>
    </dialog>`);
  const dialog = document.getElementById('cvMap');
  const el = selector => dialog.querySelector(selector);
  const fit = el('#cvFit'), all = el('#cvFull'), hint = el('#cvMapHint');
  const back = el('#cvMapBack'), canvas = el('canvas'), pins = el('#cvPins'), list = el('#cvMapRows');
  const buttons = new Map();
  const stops = el('#cvStops'), destination = el('#cvDestination');
  let full = false, timer, drive, waiting, error, paused, view, chosen, solo;

  for (const {name,s} of game.route.sectors) {
    const stop = document.createElement('button');
    stop.append(name);
    const amount = document.createElement('span');
    amount.textContent = (s/1000).toFixed(1) + ' km';
    stop.append(amount);
    stop.onclick = () => select({station:s});
    stops.lastElementChild.append(stop);
  }
  function preview(s) {
    if (!view) return;
    chosen = s;
    destination.hidden = !Number.isFinite(s);
    canvas.setAttribute('aria-valuenow', (clamp(s ?? game.car.s,view.start,view.end)/1000).toFixed(2));
    if (destination.hidden) return;
    const [x,y] = view.place(s);
    destination.style.left = x + 'px';
    destination.style.top = y + 'px';
    destination.firstChild.textContent = km(s);
  }
  function picked(e) {
    const rect = canvas.getBoundingClientRect();
    return stationAt(view.line, e.clientX-rect.left, e.clientY-rect.top);
  }
  canvas.onpointermove = e => { if (view && !waiting) preview(picked(e)); };
  canvas.onpointerleave = () => { if (!waiting) preview(null); };
  // Mouse clicks can round a fractional pointer coordinate to a whole CSS
  // pixel. At overview scale always use the distance already previewed.
  canvas.onclick = e => select({station:chosen ?? picked(e)});
  canvas.onkeydown = e => {
    let s = chosen ?? game.car.s;
    const step = e.shiftKey ? 1000 : 100;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') s -= step;
    else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') s += step;
    else if (e.key === 'Home') s = view.start;
    else if (e.key === 'End') s = view.end;
    else if (e.key === 'Enter' || e.key === ' ') {e.preventDefault(); select({station:s}); return}
    else return;
    e.preventDefault();
    preview(clamp(s, view.start, view.end));
  };
  canvas.onblur = () => { if (!waiting) preview(null); };

  function select(id) {
    if (!dialog.open) return;
    if (game.media.mode !== 'open') {
      waiting = id;
      if (Number.isFinite(id.station)) preview(id.station);
      draw();
      return;
    }
    error = jump(id, drive);
    if (error) { draw(); return; }
    paused = false;
    close();
  }

  function create(d) {
    const label = d.self ? 'You' : 'P' + d.id;
    const color = colors[d.id-1] || '#ffce4a';
    const pin = document.createElement('button'), row = document.createElement('button');
    pin.className = 'cm-pin';
    row.className = 'cm-row';
    pin.textContent = label;
    row.innerHTML = '<b></b><span></span><em></em><strong></strong>';
    row.firstChild.textContent = d.self && d.id ? 'P' + d.id + ' · You' : label;
    for (const node of [pin, row]) {
      node.dataset.driver = d.id;
      node.style.setProperty('--driver', color);
      node.disabled = d.self;
      if (!d.self) {
        node.onclick = () => select(d.id);
        node.title = 'Teleport next to ' + label;
        node.setAttribute('aria-label', node.title);
        const highlight = on => { pin.classList.toggle('lit', on); row.classList.toggle('lit', on); };
        node.onpointerenter = node.onfocus = () => highlight(true);
        node.onpointerleave = node.onblur = () => highlight(false);
      }
    }
    pins.append(pin); list.append(row);
    const pair = {pin, row, color};
    buttons.set(d.id, pair);
    return pair;
  }

  function draw() {
    if (!dialog.open || !canvas.clientWidth) return;
    const drivers = getDrivers(), me = drivers[0];
    if (solo !== !me.id) {
      solo = !me.id;
      full = solo;
      stops.hidden = !solo;
      list.parentElement.hidden = solo;
    }
    for (const [id, pair] of buttons) {
      if (!drivers.some(d => d.id === id)) {
        pair.pin.remove(); pair.row.remove(); buttons.delete(id);
      }
    }
    text(el('.cm-location strong'), game.route.sector(me.s).name);
    text(el('.cm-location span'), km(me.s) + ' / 126 km');
    text(el('.cm-title span'), me.id ? drivers.length + ' / 8' : 'Solo');
    const pending = Number.isFinite(waiting?.station) ? 'Going to ' + km(waiting.station) + '…' : 'Joining P' + waiting + '…';
    text(hint, waiting ? pending : error || (solo ? 'Select a point on the map or a destination to teleport.' : 'Select a point on the map or a driver to teleport.'));
    text(fit, me.id ? 'Convoy' : 'Nearby');
    fit.setAttribute('aria-pressed', !full);
    all.setAttribute('aria-pressed', full);
    view = chart(canvas, game.route, drivers, full, view);
    canvas.setAttribute('aria-valuemin', view.start / 1000);
    canvas.setAttribute('aria-valuemax', view.end / 1000);
    preview(chosen);
    const {ctx, place, width, height} = view;
    const used = [];
    for (const d of drivers) {
      const {pin, row, color} = buttons.get(d.id) || create(d);
      const [x,y] = place(d.s), [u,v] = pinPoint(x, y, used, width, height, view.beacon);
      used.push([u,v]);
      pin.style.left = u + 'px'; pin.style.top = v + 'px';
      ctx.strokeStyle = '#19262ea6'; ctx.fillStyle = color; ctx.lineWidth = 3.6;
      ctx.beginPath(); ctx.moveTo(u,v); ctx.lineTo(x,y); ctx.stroke();
      ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.stroke();
      ctx.beginPath(); ctx.arc(x,y,5,0,Math.PI*2); ctx.fill(); ctx.strokeStyle = '#081117'; ctx.stroke();
      const [,speed,position,status] = row.children;
      text(speed, Math.round(Math.abs(d.speed)*3.6) + ' km/h');
      text(position, km(d.s));
      text(status, d.self ? 'Ghost' : d.ghost ? 'Ghost' : d.paused ? 'Paused' : distance(d.s-me.s));
    }
  }
  function close() {
    if (!dialog.open) return;
    game.media.back();
    if (paused) game.pause(true);
  }
  const panel = {
    show() {
      waiting = 0; error = ''; chosen = null;
      text(back, paused ? 'Back' : 'Drive');
      dialog.showModal();
      draw();
      timer = setInterval(draw, 200);
    },
    ready() {
      const id = waiting;
      waiting = 0;
      if (id) select(id);
    },
    hide() {
      clearInterval(timer);
      view = null;
      dialog.close();
      buttons.clear(); pins.replaceChildren(); list.replaceChildren();
    }
  };
  function open() {
    if (dialog.open || game.media.active || game.done || game.portrait) return;
    paused = game.paused;
    drive = captureDrive(game.car);
    if (paused) game.pause(false);
    game.media.enter(panel, paused);
  }
  fit.onclick = () => {full = false; chosen = null; draw()};
  all.onclick = () => {full = true; chosen = null; draw()};
  el('#cvMapClose').onclick = back.onclick = close;
  dialog.oncancel = e => {e.preventDefault(); close()};
  dialog.onkeydown = e => {
    e.stopPropagation();
    if (e.code === 'KeyM' || e.code === 'Escape') {
      e.preventDefault();
      if (!e.repeat) close();
    }
  };
  new ResizeObserver(draw).observe(canvas);
  game.openRouteMap = open;
  return {open, close};
}
