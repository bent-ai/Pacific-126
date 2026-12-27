const GUIDE_SEEN = 'pacific126.controls.v1';

export function createDriveHUD(route) {
  const root = document.getElementById('driveHud');
  const bar = root.querySelector('.route-track');
  const fill = bar.querySelector('.route-fill');
  const rate = root.querySelector('.drive-rate');
  const rateLabel = rate.querySelector('b');
  const rateFill = rate.querySelector('i');
  const guide = root.querySelector('.drive-keys');
  const keys = [...guide.querySelectorAll('kbd')].map(element => ({
    element, codes: element.dataset.codes.split(' '), pressed: false
  }));
  const total = route.length;
  const distance = root.querySelector('.route-readout b');
  const kilometers = new Intl.NumberFormat(undefined, {minimumFractionDigits:1, maximumFractionDigits:1});
  root.querySelector('.route-readout span').textContent = '/ ' + total / 1000 + ' km';
  bar.setAttribute('aria-valuemax', total / 1000);
  let lastMeter = -1, lastStep = -1, firstStart = true;
  let timeout;

  function dismissGuide() {
    clearTimeout(timeout);
    guide.hidden = true;
    document.body.classList.remove('showing-keys');
  }

  function showGuideOnce() {
    firstStart = false;
    try { if (localStorage.getItem(GUIDE_SEEN)) return; } catch {}
    guide.hidden = false;
    if (getComputedStyle(guide).display === 'none') {
      guide.hidden = true;
      return;
    }
    document.body.classList.add('showing-keys');
    try { localStorage.setItem(GUIDE_SEEN, '1'); } catch {}
    timeout = setTimeout(dismissGuide, 4000);
  }

  return {
    dismissGuide,
    toggle() {
      dismissGuide();
      document.body.classList.toggle('hud-off');
    },
    pause(paused) {
      root.hidden = paused;
      if (paused) dismissGuide();
      else if (firstStart) showGuideOnce();
    },
    showRate(speed) {
      rate.classList.toggle('active', speed !== null && speed < 1);
      if (speed === null) return;
      const value = Math.floor(speed * 100) / 100;
      const label = value.toFixed(2) + '×';
      if (rateLabel.textContent !== label) rateLabel.textContent = label;
      rateFill.style.transform = 'scaleX(' + speed + ')';
    },
    update(position, isPressed) {
      if (root.hidden || document.body.classList.contains('hud-off')) return;
      const meter = Math.floor(Math.max(0, Math.min(total, position)));
      if (meter !== lastMeter) {
        lastMeter = meter;
        fill.style.width = 100 * meter / total + '%';
      }
      const step = Math.floor(meter / 100);
      if (step !== lastStep) {
        lastStep = step;
        distance.textContent = kilometers.format(step / 10);
        bar.setAttribute('aria-valuenow', step / 10);
        bar.setAttribute('aria-valuetext', route.sector(meter).name + ', ' +
          (step / 10).toFixed(1) + ' of ' + total / 1000 + ' km');
      }
      if (guide.hidden) return;
      for (const key of keys) {
        const down = key.codes.some(isPressed);
        if (key.pressed !== down) {
          key.element.classList.toggle('down', down);
          key.pressed = down;
        }
      }
    }
  };
}
