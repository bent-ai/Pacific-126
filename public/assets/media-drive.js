const ENTRY = 1.35;
const RETURN_CAMERA = 0.95;
const RAMP = 3;
const smooth = x => x * x * (3 - 2 * x);

export function createMediaDrive(game, createPanel) {
  const {engine, canvas, controls, audio, hud} = game;
  const panel = createPanel(game, back);
  let phase = 'road', elapsed = 0, locked = false;
  let savedInput, entrySpeed = 1, entryFocus = 0;
  let ramp = null;
  let map = null;
  // Schedule the whole fade on the audio clock. A late WebGL frame must
  // never compress the missed portion of the fade into a single volume step.
  // The settings slider and pause/resume still control the master gain.
  function fadeDrive(target, seconds, from) {
    const gain = audio.driveGain?.gain;
    if (!gain) return;
    const start = audio.context.currentTime;
    const initial = from ?? gain.value;
    const steps = Math.ceil(seconds * 40);
    // Short linear segments can be interrupted when Media is reopened.
    gain.cancelScheduledValues(start);
    gain.setValueAtTime(initial, start);
    for (let i = 1; i <= steps; i++) {
      const p = i / steps;
      gain.linearRampToValueAtTime(initial + (target - initial) * smooth(p), start + seconds * p);
    }
  }

  function enter(roadMap = null, stopped = false) {
    if (phase !== 'road' || game.paused || game.done || game.intro) return false;
    map = roadMap;
    entrySpeed = ramp?.speed ?? 1;
    entryFocus = engine.focusAmount;
    fadeDrive(0, ENTRY);
    ramp = null;
    hud.showRate(null);
    phase = 'in';
    elapsed = 0;
    hud.dismissGuide();
    savedInput = {...game.input};
    locked = document.pointerLockElement === canvas;
    if (locked) document.exitPointerLock();
    document.body.classList.add('pcm-active');
    canvas.classList.remove('pcm-target');
    if (map) {
      // Keep the road camera in place. The map has no console to zoom into.
      engine.focusAmount = 0;
      if (stopped) {
        phase = 'open';
        elapsed = ENTRY;
        audio.suspend();
      }
      map.show();
    }
    return true;
  }

  function back() {
    if (phase !== 'open' && !(map && phase === 'in')) return;
    const now = performance.now();
    const speed = phase === 'open' ? 0 : entrySpeed * (1 - smooth(elapsed / ENTRY));
    const fromMap = !!map;
    (map || panel).hide();
    map = null;
    restoreControls();
    ramp = {last:now, elapsed:0, speed, start:speed, fromMap};
    hud.showRate(speed);
    fadeDrive(1, RAMP, speed);
    audio.resume();
    canvas.focus({preventScroll:true});
    if (locked && !document.pointerLockElement) {
      try { canvas.requestPointerLock?.()?.catch(()=>{}); } catch {}
    }
  }

  function restoreControls() {
    phase = 'road';
    document.body.classList.remove('pcm-active');
    controls.syncPointer();
    engine.film.reset = true;
    game.frames = 0;
    game.sampleTime = performance.now();
    game.last = 0;
  }

  function tick(dt) {
    if (phase === 'open') {
      if (game.dirty) { game.render(0); if (!map) panel.layout(); }
      return;
    }
    const before = elapsed;
    elapsed = Math.min(ENTRY, elapsed + dt);
    const progress = elapsed / ENTRY;
    const speed = entrySpeed * (1 - smooth(progress));
    const midSpeed = entrySpeed * (1 - smooth((elapsed + before) / (2 * ENTRY)));
    engine.focusAmount = map ? 0 : entryFocus + (1 - entryFocus) * smooth(Math.max(0, (progress - .32) / .68));
    engine.slowMotion = (1 - speed) * (1 - engine.focusAmount);
    Object.assign(game.input, savedInput);
    game.render((elapsed - before) * midSpeed);
    if (game.done) {
      map?.hide();
      map = null;
      restoreControls();
      engine.focusAmount = engine.slowMotion = 0;
      audio.suspend();
      fadeDrive(1, .12);
      return;
    }
    if (elapsed >= ENTRY) {
      audio.suspend();
      phase = 'open';
      if (map) map.ready();
      else panel.show();
    }
  }

  // Start both curves on Drive. Keep the physics step capped even on a slow frame.
  function roadDelta(dt) {
    if (!ramp) return dt;
    const now = performance.now();
    const previous = ramp.elapsed;
    if (ramp.last !== null) ramp.elapsed += (now - ramp.last) / 1000;
    ramp.last = now;
    const progress = Math.min(1, ramp.elapsed / RAMP);
    const start = ramp.start;
    ramp.speed = start + (1 - start) * smooth(progress);
    engine.focusAmount = ramp.fromMap ? 0 : 1 - smooth(Math.min(1, ramp.elapsed / RETURN_CAMERA));
    engine.slowMotion = (1 - ramp.speed) * (1 - engine.focusAmount);
    hud.showRate(ramp.speed);
    const middle = Math.min(1, (previous + ramp.elapsed) / (2 * RAMP));
    if (progress >= 1) ramp = null;
    return dt * (start + (1 - start) * smooth(middle));
  }

  function pause() {
    if (ramp) {
      if (game.done) {
        ramp = null;
        engine.focusAmount = engine.slowMotion = 0;
        hud.showRate(null);
        fadeDrive(1, .12);
      } else {
        ramp.last = null;
      }
    }
    panel.pause();
  }

  function rotate(vertical) {
    if (ramp) ramp.last = null;
    panel.rotate(vertical);
  }

  return {
    enter, back, tick, roadDelta, pause, rotate, sync:panel.sync,
    get active() { return phase !== 'road'; },
    get ghost() { return phase !== 'road' || !!ramp || !!game.arrivalBlocked; },
    get driveRate() {
      if (phase === 'open') return 0;
      if (phase === 'in') return entrySpeed * (1 - smooth(elapsed / ENTRY));
      return ramp?.speed ?? 1;
    },
    get mode() { return phase; }
  };
}
