// Full-screen mode. iPhones have no Fullscreen API: there `supported` is false,
// the buttons are not shown and toggle() does nothing.

export class Fullscreen {
  /** onChange(isOn) runs after the browser really switched, however that came about (F, button, Esc). */
  constructor(doc, onChange = () => {}) {
    this.doc = doc;
    this.root = doc.documentElement;
    const { root } = this;
    this.enter = root.requestFullscreen ?? root.webkitRequestFullscreen; // iPadOS and older Safari use the prefix
    this.leave = doc.exitFullscreen ?? doc.webkitExitFullscreen;
    this.supported = !!(this.enter && this.leave && (doc.fullscreenEnabled ?? doc.webkitFullscreenEnabled));
    if (!this.supported) return;
    for (const name of ['fullscreenchange', 'webkitfullscreenchange']) doc.addEventListener(name, () => onChange(this.on));
  }

  get on() { return !!(this.doc.fullscreenElement ?? this.doc.webkitFullscreenElement); }

  /** Resolves to false when the browser refused, or when there is nothing to toggle. Never throws. */
  async toggle() {
    if (!this.supported) return false;
    try {
      // Older Safari returns nothing instead of a promise; awaiting that is fine.
      await (this.on ? this.leave.call(this.doc) : this.enter.call(this.root, { navigationUI: 'hide' }));
      return true;
    } catch { return false; }
  }
}

/** F on its own. Ctrl+F stays the browser's, and typing an f in a code box stays typing. */
export function isFullscreenKey(e) {
  return e.code === 'KeyF' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !e.target?.matches?.('textarea, input');
}
