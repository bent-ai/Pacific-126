// Standalone ES module. Both the AudioWorklet and the offline checks run the
// same DSP. State and delay lines are allocated once, outside the render loop.
const tau = Math.PI * 2
const sat = x => Math.max(0, Math.min(1, x))
const pole = (rate, hz) => 1 - Math.exp(-tau * hz / rate)
const decay = (rate, seconds) => Math.exp(-1 / (seconds * rate))
const ramp = (v, lo, hi) => sat((v - lo) / (hi - lo))
const soft = x => x / Math.sqrt(1 + 1.35 * x * x)

class Noise {
  constructor(seed) { this.seed = seed }
  next() {
    let n = this.seed
    n ^= n << 13
    n ^= n >>> 17
    n ^= n << 5
    this.seed = n
    return n / 2147483648
  }
}

// Damped bandpass with unity peak, or unit RMS for uniform noise excitation.
class Mode {
  constructor(rate, hz, q, noise = false) {
    this.z1 = this.z2 = 0
    this.rate = rate
    this.noise = noise
    this.tune(hz, q)
  }
  tune(hz, q) {
    const w = tau * Math.min(0.43, hz / this.rate)
    const a = Math.sin(w) / (2 * q)
    this.p = 2 * Math.cos(w) / (1 + a)
    this.r = (1 - a) / (1 + a)
    const g = a / (1 + a)
    this.g = this.noise ? Math.sqrt(3 * g) : g
  }
  tick(x) {
    const v = this.g * x
    const y = v + this.z1
    this.z1 = this.z2 + this.p * y
    this.z2 = -v - this.r * y
    return y
  }
}

// Each clip contains a whole number of firing events. A common crank position
// lets adjacent recordings overlap without beating as engine speed changes.
function sample(clip, event) {
  const p = (event % clip.events) * clip.stride
  const i = Math.min(clip.data.length - 1, p | 0)
  const next = i + 1 === clip.data.length ? 0 : i + 1
  return clip.data[i] + (p - i) * (clip.data[next] - clip.data[i])
}

class Track {
  constructor(table, pcm) {
    this.clips = table.map(([rpm, start, length, events]) => ({
      rpm, events, stride: length / events, data: pcm.subarray(start, start + length)
    }))
    this.a = this.b = this.clips[0]
    this.mix = 0
  }
  set(rpm) {
    const clips = this.clips
    let j = 1
    while (j < clips.length - 1 && clips[j].rpm < rpm) j++
    this.a = clips[j - 1]
    this.b = clips[j]
    const r = ramp(rpm, this.a.rpm, this.b.rpm)
    this.mix = r * r * (3 - 2 * r)
  }
  tick(event) {
    const t = this.mix
    if (t === 0) return sample(this.a, event)
    if (t === 1) return sample(this.b, event)
    return (sample(this.a, event) * (1 - t) + sample(this.b, event) * t) * (1 + 0.72 * t * (1 - t))
  }
  blend(from, to, t) {
    return this.tick(from) * (1 - t) + this.tick(to) * t
  }
}

// One independently moving traffic source. All motor pressure comes from the
// existing low-rpm takes. The rolling tires have their own quiet, dark band.
class PassingCar {
  constructor(rate, clips) {
    this.rate = rate
    this.clips = clips
    this.id = this.actor = null
    this.phase = this.age = this.window = this.write = this.delay = 0
    this.left = this.right = this.engine = this.roll = this.step = 0
    this.noise = new Noise(1)
    this.tire = new Mode(rate, 320, 0.86, true)
    this.contact = new Mode(rate, 755, 1.26, true)
    this.ear = new Float32Array(Math.ceil(rate * 0.00055) + 2)
  }
  follow(actor) {
    if (this.id !== actor.id) {
      this.id = actor.id
      this.clip = this.clips[actor.take]
      this.noise.seed = Math.imul(137 + actor.id, 0x3c6ef35f) || 1
      this.phase = (1 + this.noise.next()) * 12
      this.left = this.right = this.delay = this.window = 0
      this.ear.fill(0)
    }
    this.actor = actor
    this.age = 0
  }
  render(left, right, start, end, dt, ambience) {
    if (this.id === null) return false
    const v = this.actor
    let levelL = 0, levelR = 0, delay = this.delay
    if (v) {
      // Interpolate between visual frames, allowing for the time the sound
      // took to travel from the moving source to the driver's seat.
      const t = Math.min(this.age + dt * 0.5, 0.08)
      this.age += dt
      const f = v.front + v.df * t, s = v.side + v.ds * t
      const flight = Math.hypot(f, s, v.height) / 343
      const front = f - flight * v.forward, side = s - flight * v.right
      const range = Math.max(1, Math.hypot(front, side, v.height))
      const radial = (front * v.df + side * v.ds) / range
      const source = (front * v.forward + side * v.right) / range
      const doppler = 1 - radial / (343 + source)
      const pan = 0.86 * side / range
      const windows = 0.51 + 0.49 * Math.abs(pan) + 0.08 * front / range
      const passing = 0.46 + 0.54 * sat(Math.hypot(v.df, v.ds) / 18)
      const attenuation = Math.min(1.13, 3.9 / range) * ramp(range, 36, 15)
      const level = attenuation * windows * passing * v.alpha
      levelL = level * Math.sqrt(1 - pan)
      levelR = level * Math.sqrt(1 + pan)
      delay = pan * this.rate * 0.00049
      this.step = v.firing * doppler / this.rate
      this.engine = (0.038 + 0.079 * sat(v.speed / 21)) * (1 - 0.38 * v.brake)
      this.roll = 0.033 * ambience ** 0.65 * sat(v.speed / 29) ** 0.84
      this.tire.tune((212 + 3.7 * v.speed) * doppler, 0.86)
      this.contact.tune(752 * doppler, 1.26)
      this.lowpass = pole(this.rate, 440 + 870 * windows)
    } else if (this.left + this.right < 0.0002) {
      this.id = null
      return false
    }
    const fade = (1 - Math.exp(-dt * 112)) / (end - start)
    const dl = (levelL - this.left) * fade, dr = (levelR - this.right) * fade
    const dd = (delay - this.delay) * fade
    const ear = this.ear
    for (let i = start; i < end; i++) {
      this.phase += this.step
      const n = this.noise.next()
      const tread = this.tire.tick(n) + 0.41 * this.contact.tick(n)
      const motor = sample(this.clip, this.phase)
      this.window += this.lowpass * (this.engine * motor + this.roll * tread - this.window)
      this.left += dl
      this.right += dr
      this.delay += dd
      // Far ear receives the same signal up to a fraction of a ms later.
      ear[this.write] = this.window
      const p = this.write + ear.length - Math.abs(this.delay)
      const j = p | 0
      const far = ear[j % ear.length] * (1 - (p - j)) + ear[(j + 1) % ear.length] * (p - j)
      if (++this.write === ear.length) this.write = 0
      left[i] += this.left * (this.delay > 0 ? far : this.window)
      right[i] += this.right * (this.delay < 0 ? far : this.window)
    }
    return true
  }
}

// Filters specific to one side of the body. Air and road excite different
// resonances. Contact squeal moves and narrows with the stick-slip transition.
class Side {
  constructor(rate, index) {
    this.noise = new Noise(index ? 138915 : 1857749)
    this.tread = new Mode(rate, index ? 238 : 209, 2.8, true)
    this.road = new Mode(rate, index ? 612 : 656, 0.65, true)
    this.rainGlass = new Mode(rate, index ? 2760 : 2360, 1.04, true)
    this.rainRoof = new Mode(rate, index ? 815 : 749, 1.6, true)
    this.patter = 0
    this.rainDecay = decay(rate, .006)
    this.wind = new Mode(rate, index ? 257 : 303, 0.51, true)
    this.glass = new Mode(rate, index ? 1210 : 1310, 0.66, true)
    this.surf = new Mode(rate, index ? 519 : 574, 0.54, true)
    this.foam = new Mode(rate, 2410, 0.7, true)
    this.scrub = new Mode(rate, index ? 771 : 727, 8, true)
    this.squeal = new Mode(rate, index ? 1492 : 1577, 10, true)
    this.grit = new Mode(rate, index ? 1780 : 2190, 2.2, true)
    this.pit = new Mode(rate, index ? 412 : 376, 4, true)
    this.wander = new Mode(rate, index ? 14 : 9, 0.65, true)
    this.grainDecay = decay(rate, 0.0034)
    this.highpass = pole(rate, 24)
    this.lowpass = pole(rate, 8600)
    this.shake = this.grain = this.dc = this.high = 0
  }
  tick(roll, air, waves, tire, gravel, rain) {
    const a = this.noise.next()
    const b = this.noise.next()
    this.shake = this.wander.tick(a)
    const tarmac = roll * (0.62 * this.tread.tick(a) + 0.29 * this.road.tick(a))
    const draft = air * (0.66 * this.wind.tick(b) + 0.095 * this.glass.tick(b))
    const surf = waves * (this.surf.tick(a) + 0.15 * this.foam.tick(a))
    const rubber = tire * (this.scrub.tick(b) + 0.34 * this.squeal.tick(b))
    // Discrete stones hit the arch on the side nearest the shoulder.
    if (gravel > 0 && b > 1 - gravel) this.grain = 0.36 + 0.64 * a * a
    this.grain *= this.grainDecay
    const stone = this.grain * b
    const grit = 0.081 * this.pit.tick(stone) + 0.046 * this.grit.tick(stone)
    if (rain > 0) {
      this.patter = b > .996 ? .18 + .82*a*a : this.patter*this.rainDecay
      const showers = this.rainRoof.tick(b)*.38 + this.rainGlass.tick(a)*(.23 + this.patter*1.38)
      return tarmac + draft + surf + rubber + grit + rain*showers
    }
    return tarmac + draft + surf + rubber + grit
  }
  output(x) {
    this.high += (x - this.high) * this.lowpass
    this.dc += (this.high - this.dc) * this.highpass
    return soft(this.high - this.dc)
  }
}

// Four reflecting surfaces scatter impulses with different path lengths.
class Interior {
  constructor(rate) {
    this.absorb = pole(rate, 2720)
    this.a = new Float32Array(Math.round(rate * 0.00343))
    this.b = new Float32Array(Math.round(rate * 0.00539))
    this.c = new Float32Array(Math.round(rate * 0.0071))
    this.d = new Float32Array(Math.round(rate * 0.0097))
    this.i = this.j = this.k = this.l = 0
    this.a1 = this.b1 = this.c1 = this.d1 = 0
    this.left = this.right = 0
  }
  tick(x) {
    this.a1 += this.absorb * (this.a[this.i] - this.a1)
    this.b1 += this.absorb * (this.b[this.j] - this.b1)
    this.c1 += this.absorb * (this.c[this.k] - this.c1)
    this.d1 += this.absorb * (this.d[this.l] - this.d1)
    const a = this.a1 + this.b1, b = this.a1 - this.b1
    const c = this.c1 + this.d1, d = this.c1 - this.d1
    this.a[this.i++] = x + 0.31 * (a + c)
    this.b[this.j++] = x + 0.27 * (b + d)
    this.c[this.k++] = x + 0.24 * (a - c)
    this.d[this.l++] = x + 0.21 * (b - d)
    if (this.i === this.a.length) this.i = 0
    if (this.j === this.b.length) this.j = 0
    if (this.k === this.c.length) this.k = 0
    if (this.l === this.d.length) this.l = 0
    this.left = 0.17 * (b - 0.86 * d) + 0.067 * (a - c)
    this.right = 0.162 * (a - c) + 0.059 * (b - 0.86 * d)
  }
}

export class Cabin {
  constructor(rate, state, bank) {
    this.rate = rate
    this.room = new Interior(rate)
    this.noise = new Noise(0x992af)
    this.left = new Side(rate, 0)
    this.right = new Side(rate, 1)

    this.power = new Track(bank.table.power, bank.pcm)
    this.traffic = Array.from({ length: 4 }, () => new PassingCar(rate, this.power.clips))
    this.hasTraffic = false
    this.setTraffic(state.traffic)
    this.coastTrack = new Track(bank.table.coast, bank.pcm)
    this.shiftsAudio = bank.table.shift.map(([rpm, start, length]) => ({
      rpm, data: bank.pcm.subarray(start, start + length)
    }))
    this.intake = new Track(bank.table.intake, bank.pcm)
    this.seek = new Noise(0x39a81)
    this.offsetA = this.blend = 0
    this.offsetB = 78
    this.blendRate = 2.71
    this.shift = null
    this.shiftPos = this.shiftPitch = this.shiftLevel = 0
    this.caseMode = new Mode(rate, 191, 1.58)
    this.mount = new Mode(rate, 127, 1.44)
    this.motorLP = pole(rate, 5120)
    this.trunkLP = pole(rate, 1470)
    this.drive = this.trunk = this.phase = 0
    this.bankBody = this.shaftBody = 0
    this.bankLP = pole(rate, 218)
    this.shaftLP = pole(rate, 131)
    this.floor = new Mode(rate, 85, 1.42, true)
    this.door = new Mode(rate, 159, 2.9, true)
    this.bang = new Mode(rate, 73, 3.1, true)
    this.latch = new Mode(rate, 1760, 4.8, true)
    this.metal = new Mode(rate, 541, 3.8, true)
    this.rough = new Mode(rate, 34, 0.71, true)
    this.gust = new Mode(rate, 1.9, 0.58, true)
    this.rpmEase = 1 - decay(rate, 0.014)
    this.chassisDecay = decay(rate, 0.034)
    this.clickDecay = decay(rate, 0.005)
    this.slamDecay = decay(rate, 0.109)

    this.reflection = new Float32Array(Math.ceil(rate * 0.068))
    this.taps = [0.00032, 0.00161, 0.00278, 0.00423, 0.00713, 0.0117, 0.0241, 0.0603]
      .map(sec => Math.round(rate * sec))
    this.t = this.write = this.delay = this.absDelay = 0
    this.thud = this.click = this.slam = 0
    this.coupling = this.breeze = this.bridge = 0
    this.speed = state.speed
    this.load = state.load
    this.overrun = state.overrun
    this.rpm = this.revs = state.rpm
    this.slip = state.slip
    this.coast = state.coast
    this.ambience = state.ambience ?? .22
    this.gravel = state.gravel
    this.state = { ...state }
    this.shifts = state.shifts
    this.gear = state.gear
    this.seam = this.impact = 0
  }

  setTraffic(actors) {
    if (!actors?.length && !this.hasTraffic) return
    for (const voice of this.traffic) voice.actor = null
    if (!actors?.length) return
    for (const actor of actors) {
      let free = null
      for (const voice of this.traffic) {
        if (voice.id === actor.id) { free = voice; break }
        if (voice.id === null) free = voice
      }
      free?.follow(actor)
    }
    this.hasTraffic = true
  }

  set(a) {
    this.setTraffic(a.traffic)
    this.rpmEase = 1 - decay(this.rate, 0.004 + 0.34 * Math.min(0.064, a.dt))
    if (a.shifts < this.shifts || (!a.speed && this.speed > 8 && !a.impact)) {
      this.shift = null
      this.delay = this.thud = this.slam = 0
      this.speed = a.speed
      this.rpm = this.revs = a.rpm
      this.load = a.load
      this.overrun = a.overrun
    } else if (a.shifts > this.shifts || a.gear !== this.gear) {
      const up = a.gear > this.gear && this.gear > 0
      const push = this.load * ramp(this.rpm, 2400, 8100)
      this.click = a.manual ? 0.035 : 0.008
      this.delay = Math.round(this.rate * (up ? 0.085 : 0.139))
      this.coupling = 0.027 + 0.063 * push
      if (up && push > 0.08) {
        this.shift = this.shiftsAudio[this.shifts % this.shiftsAudio.length]
        this.shiftPos = -0.006 * 32000
        this.shiftPitch = (32000 / this.rate) * Math.max(0.79, Math.min(1.26, this.rpm / this.shift.rpm))
        this.shiftLevel = 0.78 * push
      }
    }
    if (a.seam > this.seam + 0.032) this.thud = Math.max(this.thud, a.seam * 0.098)
    if (a.impact > this.impact + 0.035) this.slam = Math.max(this.slam, 0.24 * a.impact)
    this.seam = a.seam
    this.impact = a.impact
    this.gear = a.gear
    this.shifts = a.shifts
    this.state = a
  }

  render(left, right) {
    // Parameter-rate calculations never span more than a render quantum,
    // including on browsers with a 1024-frame ScriptProcessor fallback.
    for (let i = 0; i < left.length; i += 128) {
      this.block(left, right, i, Math.min(i + 128, left.length))
    }
  }

  block(left, right, start, end) {
    const a = this.state
    const rate = this.rate
    const dt = (end - start) / rate
    this.t += dt
    this.speed += (a.speed - this.speed) * (1 - Math.exp(-dt * 17))
    this.load += (a.load - this.load) * (1 - Math.exp(-dt * 94))
    this.overrun += (a.overrun - this.overrun) * (1 - Math.exp(-dt * 58))
    this.gravel += (a.gravel - this.gravel) * (1 - Math.exp(-dt * 28))
    this.slip += (a.slip - this.slip) * (1 - Math.exp(-dt * 32))
    this.coast += (a.coast - this.coast) * (1 - Math.exp(-dt * 2))
    this.ambience += ((a.ambience ?? .22) - this.ambience) * (1 - Math.exp(-dt * 18))
    const speed = this.speed
    const load = this.load
    const high = ramp(this.rpm, 4100, 8900)
    const rev = ramp(this.rpm, 900, 9000)

    this.bridge += ((a.bridge ? 1 : 0) - this.bridge) * (1 - Math.exp(-dt * 14))
    this.power.set(this.rpm)
    this.coastTrack.set(this.rpm)
    this.intake.set(this.rpm)
    const coastMix = ramp(this.rpm, 2670, 4540) * (1 - load) ** 2
    const amplitude = 0.188 + 0.097 * rev + (0.322 + 0.291 * rev) * load ** 1.24 + 0.057 * this.overrun
    const bankGain = ramp(this.rpm, 930, 1460) * (0.37 + 0.21 * high)
    const shaftGain = ramp(this.rpm, 1480, 3420) * (0.191 + 0.128 * high)
    const open = 0.13 + load * (0.68 + 0.19 * high) + 0.6 * this.overrun
    const texture = amplitude * ramp(this.rpm, 930, 1970) *
      (0.048 + load * (0.409 + 0.085 * high) + 0.39 * this.overrun)
    const moving = ramp(speed, 0, 4.3)
    // Closed windows suppress hiss more than structure-borne tire noise.
    // Leave the sampled engine, shift transients and tyre-slip cues intact.
    const roll = this.ambience**.70 * moving * (0.007 + 0.030 * Math.sqrt(speed / 56)) * (1 + 1.4 * this.gravel)
    const air = this.ambience * 0.043 * (speed / 62) ** 1.45
    const rainLevel = (a.rain || 0) * this.ambience**.7 * (.049 + .00035*speed)
    const wind = air * (1 + 0.063 * this.breeze)
    const wave = 0.57 + 0.27 * Math.sin(this.t * 0.792) + 0.142 * Math.sin(this.t * 1.196 + 2)
    const surf = this.ambience * (0.002 + 0.008 * wave) * this.coast / (1 + speed * 0.092)
    const grip = ramp(this.slip, 0.11, 0.94)
    const squeak = grip * (0.031 + 0.072 * grip) * (1 - this.gravel * 0.84) * Math.max(moving, a.spin)
    const gravel = this.gravel * Math.min(210, speed * 4.5) / rate
    const base = 492 + 287 * grip + 178 * a.brake + 83 * a.spin
    const q = 5.5 + 41 * grip * grip
    this.left.scrub.tune(base * (1 + 0.036 * this.left.shake), q)
    this.right.scrub.tune(base * (1.088 + 0.039 * this.right.shake), q * 0.87)
    this.left.squeal.tune(base * (1.97 + 0.08 * this.right.shake), q * 0.82)
    this.right.squeal.tune(base * (2.07 + 0.05 * this.left.shake), q)
    const ring = this.reflection
    const taps = this.taps

    // Reuse the output block for the moving sources. Missing actors fade out.
    const traffic = this.hasTraffic
    if (traffic) {
      left.fill(0, start, end)
      right.fill(0, start, end)
      this.hasTraffic = false
      for (const voice of this.traffic) {
        if (voice.render(left, right, start, end, dt, this.ambience)) this.hasTraffic = true
      }
    }

    // At a held rpm, vary which part of each take is heard. The two
    // positions differ by whole engine cycles so firing order stays intact.
    if (this.blend >= 1) {
      this.blend -= 1
      this.offsetA = this.offsetB
      this.offsetB = 6 * Math.floor(26 + this.seek.next() * 25)
      this.blendRate = 2.93 + 0.68 * rev + 1.1 * this.seek.next()
    }
    const fade = this.blend * this.blend * (3 - 2 * this.blend)
    const overlap = fade * (1 - fade)
    const bodyLevel = 1 + (0.56 - 0.25 * rev) * overlap
    const detailLevel = 1 + 1.16 * overlap
    this.blend += this.blendRate * dt

    for (let i = start; i < end; i++) {
      const x = this.noise.next()
      const y = this.noise.next()
      this.breeze = this.gust.tick(y)
      this.revs += (a.rpm - this.revs) * this.rpmEase
      this.rpm += (this.revs - this.rpm) * this.rpmEase
      this.phase += this.rpm / (20 * rate)
      if (this.delay > 0 && --this.delay === 0) this.thud = this.coupling
      if (this.absDelay > 0) this.absDelay--
      if (a.abs > 0.1 && moving && !this.absDelay) {
        this.thud = Math.max(this.thud, a.abs * 0.041)
        this.absDelay = Math.round(rate * (0.071 + 0.012 * x))
      }

      const from = this.phase + this.offsetA
      const to = this.phase + this.offsetB
      const main = this.power.blend(from, to, fade)
      const trailing = coastMix > 0 ? this.coastTrack.blend(from, to, fade) : 0
      // Three firing events per crank revolution. Filtered copies of the
      // same takes emphasize each bank and the crank through the rear mounts.
      this.bankBody += this.bankLP * (this.power.tick(this.phase * 0.5 + 12.15) - this.bankBody)
      this.shaftBody += this.shaftLP * (this.power.tick(this.phase / 3 + 0.124) - this.shaftBody)
      let recording = amplitude * (bodyLevel * (main + coastMix * (trailing - main)) +
        bankGain * this.bankBody + shaftGain * this.shaftBody)
      if (this.shift) {
        const index = this.shiftPos | 0
        if (this.shiftPos >= 0 && index + 1 < this.shift.data.length) {
          const data = this.shift.data
          const part = this.shiftPos - index
          recording += this.shiftLevel * (data[index] + part * (data[index + 1] - data[index]))
        }
        this.shiftPos += this.shiftPitch
        if (this.shiftPos >= this.shift.data.length) this.shift = null
      }
      if (texture) recording += texture * detailLevel * this.intake.blend(from, to, fade)
      this.drive += this.motorLP * (recording - this.drive)
      this.trunk += this.trunkLP * (this.drive - this.trunk)
      const motor = this.trunk + open * (this.drive - this.trunk) +
        0.15 * this.caseMode.tick(this.drive) + 0.238 * this.mount.tick(this.drive)
      const impact = this.thud + this.slam
      const floor = this.floor.tick(x) * (roll * (0.72 + 0.34 * this.bridge))
      const pillar = this.door.tick(y) * (roll * (0.36 + 0.17 * this.bridge) + air * 0.21)
      const suspension = this.bang.tick(x * impact) + this.metal.tick(y *
        (0.23 * impact + 0.44 * this.slam + this.click)) + this.latch.tick(x * (this.click + 0.18 * this.slam))
      this.thud *= this.chassisDecay
      this.slam *= this.slamDecay
      this.click *= this.clickDecay
      const surface = 1 + 0.093 * this.rough.tick(y)
      const roadL = this.left.tick(roll * surface, wind, surf, squeak * (0.8 + 0.21 * a.corner), gravel * (1 - a.pan), rainLevel)
      const roadR = this.right.tick(roll * surface, wind, surf * 0.54, squeak * (0.8 - 0.21 * a.corner), gravel * (1 + a.pan), rainLevel)

      // Rear-engine direct arrival, early reflections from glass and roof,
      // and a faint longer return on stretches with a rock face to the right.
      const p = this.write + ring.length
      ring[this.write] = motor
      if (++this.write === ring.length) this.write = 0
      const common = floor + pillar + suspension + 0.716 * motor
      this.room.tick(motor + 0.51 * suspension)
      const earL = 0.072 * ring[(p - taps[0]) % ring.length] - 0.107 * ring[(p - taps[2]) % ring.length] +
        0.081 * ring[(p - taps[4]) % ring.length] + 0.052 * ring[(p - taps[6]) % ring.length]
      const earR = 0.098 * ring[(p - taps[1]) % ring.length] + 0.096 * ring[(p - taps[3]) % ring.length] -
        0.077 * ring[(p - taps[5]) % ring.length] + (0.012 + 0.075 * a.rock) * ring[(p - taps[7]) % ring.length]
      const center = common + 0.5 * (earL + earR + this.room.left + this.room.right)
      const width = 0.36 * (earL - earR + this.room.left - this.room.right)
      left[i] = this.left.output(center + width + roadL + (traffic ? left[i] : 0))
      right[i] = this.right.output(center - width + roadR + (traffic ? right[i] : 0))
    }
  }
}

if (typeof registerProcessor === 'function') {
  registerProcessor('gt3-cabin', class extends AudioWorkletProcessor {
    constructor(options) {
      super()
      this.cabin = new Cabin(sampleRate, options.processorOptions.state, options.processorOptions.bank)
      this.port.onmessage = event => this.cabin.set(event.data)
    }
    process(inputs, outputs) {
      this.cabin.render(outputs[0][0], outputs[0][1])
      return true
    }
  })
}
