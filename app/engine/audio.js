// engine/audio.js — audio bus: master/group volume, play helper, mute.
export class AudioBus {
  constructor(howler = window.Howler) {
    this.howler = howler;
    this.master = 1;
    this.groups = { sfx: 1, music: 1, voice: 1 };
    this.playCount = 0;
    this.muted = false;
  }
  setMaster(v) { this.master = v; if (this.howler) this.howler.volume(v); return this; }
  setGroup(name, v) { this.groups[name] = v; return this; }
  groupVolume(name) { return this.master * (this.groups[name] === undefined ? 1 : this.groups[name]); }
  mute(on = true) { this.muted = !!on; if (this.howler) this.howler.mute(!!on); return this; }
  play(howl, { group = 'sfx', rate, volume = 1 } = {}) {
    this.playCount++;
    const id = howl.play();
    if (rate !== undefined) howl.rate(rate, id);
    howl.volume(Math.max(0, Math.min(1, volume * this.groupVolume(group))), id);
    return id;
  }
  stop(howl) { howl.stop(); }
}