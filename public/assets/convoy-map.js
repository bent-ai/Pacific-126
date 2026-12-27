import {captureDrive} from './convoy-landing.js';

const clamp = (x, min, max) => Math.max(min, Math.min(max, x));
const km = s => (Math.max(0, s) / 1000).toFixed(2) + ' km';
const distance = s => (s < 0 ? '−' : '+') + (Math.abs(s) < 1000 ? Math.round(Math.abs(s)) + ' m' : km(Math.abs(s)));
const text = (node, value) => { if (node.textContent !== value) node.textContent = value; };

// Orient the course left to right. Sample the same centreline, coastline and
// named sectors as the driving engine. A fitted view keeps the convoy in frame.
function chart(canvas, route, drivers, full) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const pixelWidth = Math.round(width * ratio), pixelHeight = Math.round(height * ratio);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  const from = Math.min(...drivers.map(d => d.s)), to = Math.max(...drivers.map(d => d.s));
  const span = full ? route.length : Math.min(route.length, Math.max(1050, (to - from) * 1.25));
  const start = clamp((from + to - span) / 2, 0, route.length - span), end = start + span;
  const a = route.at(start), b = route.at(end);
  const pad = Math.min(64, width * .145);
  const scale = (width - 2 * pad) / (a.z - b.z);
  const samples = [];
  let min = Infinity, max = -Infinity;
  for (let i = 0; i <= 480; i++) {
    const p = route.at(start + i * span / 480);
    min = Math.min(min, p.x);
    max = Math.max(max, p.x);
    samples.push(p);
  }
  const cross = Math.min(scale * (span > 15000 ? 5 : 1.4), height * .36 / Math.max(1, max - min));
  const x = p => pad + (a.z - p.z) * scale;
  const y = p => height * .51 + (p.x - (min + max) * .5) * cross;
  const place = s => {
    const p = route.at(clamp(s, start, end));
    return [x(p), y(p)];
  };
  const path = new Path2D(), shore = new Path2D();
  const edge = p => y(p) - Math.max(14, p.coast * cross);
  shore.moveTo(-2, edge(a));
  for (const p of samples) {
    path.lineTo(x(p), y(p));
    shore.lineTo(x(p), edge(p));
  }
  shore.lineTo(width + 2, edge(b));
  shore.lineTo(width + 2, -2);
  shore.lineTo(-2, -2);
  shore.closePath();
  ctx.fillStyle = '#1a2928';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#102331';
  ctx.fill(shore);
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#40606b';
  ctx.stroke(shore);
  // Low contrast relief and grid stay below the interactive driver layer.
  ctx.strokeStyle = '#badac413';
  for (let i = 0; i < height / 10 + 3; i++) {
    ctx.beginPath();
    for (let vx = -5; vx <= width + 5; vx += 4) {
      const u = vx / width;
      const vy = height * .48 + i * 10 + 15 * Math.sin(u * 9 + i * .22) + 6 * Math.sin(u * 26 + i * .14);
      ctx.lineTo(vx, vy);
    }
    ctx.stroke();
  }
  ctx.strokeStyle = '#bbd7ed0d';
  ctx.beginPath();
  for (let i = .5; i < width; i += 48) {ctx.moveTo(i, 0); ctx.lineTo(i, height)}
  for (let i = .5; i < height; i += 48) {ctx.moveTo(0, i); ctx.lineTo(width, i)}
  ctx.stroke();
  ctx.lineCap = ctx.lineJoin = 'round';
  for (const [color, weight] of [['#080e13',10], ['#66706d',7], ['#ffcf50',4]]) {
    ctx.lineWidth = weight;
    ctx.strokeStyle = color;
    ctx.stroke(path);
  }
  ctx.font = '600 12px system-ui';
  ctx.textAlign = 'center';
  const points = [{s:start}, ...route.sectors.filter(d => d.s > start && d.s < end), {s:end}];
  let previous = -Infinity;
  for (const {s, name} of points) {
    const [px, py] = place(s);
    ctx.fillStyle = '#fff1b8';
    ctx.beginPath(); ctx.arc(px, py, name ? 2.2 : 4.5, 0, Math.PI*2); ctx.fill();
    if (px - previous < 114 || (name && width - pad - px < 114) || height < 245) continue;
    previous = px;
    ctx.fillStyle = '#c5d1ce';
    ctx.fillText(name || km(s), clamp(px, 42, width - 42), height - 19);
  }
  return {ctx, place, width, height};
}

// Fan out overlapping labels, while each leader ends at the exact road position.
export function pinPoint(x, y, used, width, height) {
  const fit = (a,b) => [clamp(a, 23, width-23), clamp(b, 23, height-23)];
  const available = (a,b) => used.every(([u,v]) => Math.abs(u-a) >= 44 || Math.abs(v-b) >= 44);
  const belowTitle = (a,b) => a >= (width < 500 ? 159 : 195) || b >= (height < 300 ? 72 : 95);
  for (const radius of [45, 88, 132]) {
    for (const dx of [0, -48, 48, -96, 96, -144, 144]) {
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
          <canvas aria-hidden="true"></canvas>
          <div class="cm-location"><strong></strong><span></span></div>
          <div id="cvPins"></div>
        </section>
        <aside><div class="cm-title"><b>Drivers</b><span></span></div><div id="cvMapRows"></div></aside>
      </div>
      <footer><span id="cvMapHint" role="status"></span><button id="cvMapBack">Drive</button></footer>
    </dialog>`);
  const dialog = document.getElementById('cvMap');
  const el = selector => dialog.querySelector(selector);
  const fit = el('#cvFit'), all = el('#cvFull'), hint = el('#cvMapHint');
  const back = el('#cvMapBack'), canvas = el('canvas'), pins = el('#cvPins'), list = el('#cvMapRows');
  const buttons = new Map();
  let full = false, timer, drive, waiting, error, paused;

  function select(id) {
    if (!dialog.open) return;
    if (game.media.mode !== 'open') {
      waiting = id;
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
    for (const [id, pair] of buttons) {
      if (!drivers.some(d => d.id === id)) {
        pair.pin.remove(); pair.row.remove(); buttons.delete(id);
      }
    }
    text(el('.cm-location strong'), game.route.sector(me.s).name);
    text(el('.cm-location span'), km(me.s) + ' / 126 km');
    text(el('.cm-title span'), me.id ? drivers.length + ' / 8' : 'Solo');
    text(hint, waiting ? 'Joining P' + waiting + '…' : error ||
      (drivers.length > 1 ? 'Select a driver to teleport beside them.' : me.id ? 'Waiting for other drivers.' : 'Join a room to drive with friends.'));
    text(fit, me.id ? 'Convoy' : 'Nearby');
    fit.setAttribute('aria-pressed', !full);
    all.setAttribute('aria-pressed', full);
    const {ctx, place, width, height} = chart(canvas, game.route, drivers, full);
    const used = [];
    for (const d of drivers) {
      const {pin, row, color} = buttons.get(d.id) || create(d);
      const [x,y] = place(d.s), [u,v] = pinPoint(x, y, used, width, height);
      used.push([u,v]);
      pin.style.left = u + 'px'; pin.style.top = v + 'px';
      ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(u,v); ctx.lineTo(x,y); ctx.stroke();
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
      waiting = 0; error = '';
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
  fit.onclick = () => {full = false; draw()};
  all.onclick = () => {full = true; draw()};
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
