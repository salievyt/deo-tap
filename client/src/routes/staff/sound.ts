// Short two-tone alert via WebAudio (no files). Browsers only allow audio after
// a user gesture, so the context is created/resumed on the first interaction.
let ctx: AudioContext | null = null;
export function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    ctx = null;
  }
}
export function audioReady() {
  return ctx?.state === "running";
}
export function soundEnabled() {
  try {
    return localStorage.getItem("deo-staff-sound") !== "off";
  } catch {
    return true;
  }
}
export function setSoundEnabled(on: boolean) {
  try {
    localStorage.setItem("deo-staff-sound", on ? "on" : "off");
  } catch {
    /* not remembered */
  }
}
export function beep(urgent = false) {
  if (!ctx || ctx.state !== "running" || !soundEnabled()) return false;
  const tones = urgent ? [988, 740, 988] : [880, 660];
  tones.forEach((freq, i) => {
    const osc = ctx!.createOscillator(),
      gain = ctx!.createGain();
    const start = ctx!.currentTime + i * 0.18;
    osc.frequency.value = freq;
    osc.type = "sine";
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.25, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.16);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(start);
    osc.stop(start + 0.17);
  });
  return true;
}
