// The sound of space, made here from plain waves. Off until you turn it on.
let audio = null
let loud = null
let isOn = localStorage.getItem('sound') === 'on'

function build() {
  audio = new AudioContext()
  loud = audio.createGain()
  loud.gain.value = 0
  loud.connect(audio.destination)

  const low = audio.createBiquadFilter()
  low.type = 'lowpass'
  low.frequency.value = 420
  low.connect(loud)
  // Four slow tones that drift a little against each other.
  for (const [tone, level] of [[55, 0.13], [82.6, 0.07], [110.3, 0.05], [165.2, 0.022]]) {
    const wave = audio.createOscillator()
    wave.type = 'triangle'
    wave.frequency.value = tone
    const gain = audio.createGain()
    gain.gain.value = level
    const drift = audio.createOscillator()
    drift.frequency.value = 0.03 + Math.random() * 0.06
    const depth = audio.createGain()
    depth.gain.value = level * 0.55
    drift.connect(depth).connect(gain.gain)
    wave.connect(gain).connect(low)
    wave.start()
    drift.start()
  }
}

/** A short burst of soft noise that slides from one pitch to another. */
function sweep(from, to, long, level) {
  if (!isOn || audio === null) return
  const now = audio.currentTime
  const noise = audio.createBufferSource()
  noise.buffer = audio.createBuffer(1, audio.sampleRate * long, audio.sampleRate)
  noise.buffer.getChannelData(0).forEach((_, i, all) => (all[i] = Math.random() * 2 - 1))
  const band = audio.createBiquadFilter()
  band.type = 'bandpass'
  band.Q.value = 1.6
  band.frequency.setValueAtTime(from, now)
  band.frequency.exponentialRampToValueAtTime(to, now + long)
  const gain = audio.createGain()
  gain.gain.setValueAtTime(0.0001, now)
  gain.gain.exponentialRampToValueAtTime(level, now + long * 0.3)
  gain.gain.exponentialRampToValueAtTime(0.0001, now + long)
  noise.connect(band).connect(gain).connect(loud)
  noise.start()
}

function start() {
  if (audio === null) build()
  audio.resume()
  loud.gain.setTargetAtTime(0.5, audio.currentTime, 0.8)
}

export const sound = {
  isOn: () => isOn,
  toggle() {
    isOn = !isOn
    localStorage.setItem('sound', isOn ? 'on' : 'off')
    if (isOn) start()
    else loud?.gain.setTargetAtTime(0, audio.currentTime, 0.15)
    return isOn
  },
  /** Two soft bells: Claude is done, or asks something. */
  ring() {
    if (!isOn || audio === null) return
    ;[784, 1175].forEach((tone, i) => {
      const at = audio.currentTime + i * 0.13
      const wave = audio.createOscillator()
      const gain = audio.createGain()
      wave.frequency.value = tone
      gain.gain.setValueAtTime(0.0001, at)
      gain.gain.exponentialRampToValueAtTime(0.12, at + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.9)
      wave.connect(gain).connect(loud)
      wave.start(at)
      wave.stop(at + 1)
    })
  },
  /** Browsers allow sound only after the first click or key. */
  wake: () => isOn && start(),
  fly: () => sweep(180, 900, 1.1, 0.35),
  back: () => sweep(800, 160, 0.9, 0.28),
  birth: () => sweep(60, 1500, 2.6, 0.7),
}
