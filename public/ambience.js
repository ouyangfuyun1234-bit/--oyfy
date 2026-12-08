const sounds = {
  pine: { filter: 'lowpass', cutoff: 440, air: .13, melody: [196, 247, 294, 330, 294], interval: 5.4 },
  rain: { filter: 'bandpass', cutoff: 1390, air: .15, melody: [220, 262, 330, 392, 330], interval: 4.4 },
  chime: { filter: 'lowpass', cutoff: 180, air: .06, melody: [174.6, 261.6, 349.2, 440, 261.6], interval: 6.4 },
};
let context, output, noise, timer, lower = false;
function volume() {
  if (output) output.gain.setTargetAtTime(lower ? .075 : .38, context.currentTime, .22);
}

export const ambience = {
  quiet(value) { lower = value; volume(); },
  async set(name) {
    clearInterval(timer);
    if (noise) { noise.stop(); noise = undefined; }
    if (!sounds[name]) { if (context) await context.suspend(); return; }
    if (!context) {
      context = new (window.AudioContext || window.webkitAudioContext)();
      output = context.createGain(); output.gain.value = 0; output.connect(context.destination);
    }
    await context.resume(); volume();
    const sound = sounds[name];
    const samples = context.createBuffer(1, context.sampleRate * 4, context.sampleRate);
    const channel = samples.getChannelData(0);
    for (let i = 0; i < channel.length; i++) channel[i] = 2 * Math.random() - 1;
    noise = context.createBufferSource(); noise.buffer = samples; noise.loop = true;
    const filter = context.createBiquadFilter(); filter.type = sound.filter; filter.frequency.value = sound.cutoff;
    const air = context.createGain(); air.gain.value = sound.air;
    noise.connect(filter).connect(air).connect(output); noise.start();
    let note = 0;
    function phrase() {
      const t = context.currentTime;
      const freq = sound.melody[note++ % sound.melody.length];
      for (const [ratio, gainLevel] of [[1, .16], [2.01, .035], [name === 'chime' ? 3.19 : 1.5, .026]]) {
        const osc = context.createOscillator(), gain = context.createGain();
        osc.frequency.value = freq * ratio;
        gain.gain.setValueAtTime(.0001, t);
        gain.gain.exponentialRampToValueAtTime(gainLevel, t + .16);
        gain.gain.exponentialRampToValueAtTime(.0001, t + 4.6);
        osc.connect(gain).connect(output); osc.start(t); osc.stop(t + 4.65);
      }
    }
    phrase(); timer = setInterval(phrase, sound.interval * 1000);
  },
};
