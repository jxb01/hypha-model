// engine/ui.js — tiny built-in DOM UI layer: HUD, overlay screens, toast, flash, stat line.
const CSS = [
  '.hy-hud{position:fixed;top:12px;left:16px;z-index:20;display:flex;gap:18px;align-items:baseline;background:#0c1220cc;border:1px solid #1e2a44;border-radius:12px;padding:8px 16px;font-size:15px;color:#e6eaf2}',
  '.hy-stat{position:fixed;bottom:14px;right:16px;z-index:20;font-size:12.5px;color:#8a94a6;font-variant-numeric:tabular-nums;text-align:right}',
  '.hy-stat b{color:#5be49b;font-weight:600}',
  '.hy-toast{position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:22;color:#ffd15c;font-size:20px;font-weight:600;text-shadow:0 2px 10px #000;pointer-events:none;transition:opacity .4s;opacity:0}',
  '.hy-flash{position:fixed;inset:0;background:#ff3355;opacity:0;pointer-events:none;z-index:18;transition:opacity .3s}',
  '.hy-overlay{position:fixed;inset:0;z-index:30;display:none;align-items:center;justify-content:center;background:#04070cd9;color:#e6eaf2}',
  '.hy-overlay.show{display:flex}',
  '.hy-overlay .card{text-align:center;border:1px solid #23304a;border-radius:16px;padding:26px 40px;background:#0b1220f2;min-width:340px}',
  '.hy-overlay h2{margin:0 0 10px;font-size:26px}',
  '.hy-overlay p{color:#8a94a6;font-size:13px;margin:6px 0}',
  '.hy-overlay .levels{display:flex;flex-direction:column;gap:8px;margin:16px 0}',
  '.hy-overlay .row{display:flex;gap:8px;justify-content:center;margin-top:14px}',
  '.hy-btn{background:#121826;color:#dbe4f5;border:1px solid #23304a;border-radius:9px;padding:9px 16px;font-size:14px;cursor:pointer;font-family:inherit}',
  '.hy-btn:hover:not(:disabled){border-color:#4d6bfe}',
  '.hy-btn.primary{border-color:#4d6bfe;background:#1a2440}',
  '.hy-btn:disabled{opacity:.35;cursor:default}',
  '.hy-small{font-size:12px;color:#6f7b90}',
].join('');

export class UI {
  constructor(root = document.body) {
    if (!document.getElementById('hy-ui-style')) { const st = document.createElement('style'); st.id = 'hy-ui-style'; st.textContent = CSS; document.head.appendChild(st); }
    const mk = (cls, tag = 'div') => { const n = document.createElement(tag); n.className = cls; root.appendChild(n); return n; };
    this.hudEl = mk('hy-hud'); this.statEl = mk('hy-stat'); this.toastEl = mk('hy-toast');
    this.flashEl = mk('hy-flash'); this.overlayEl = mk('hy-overlay');
    this._toastTimer = 0;
  }
  setHud(html) { this.hudEl.innerHTML = html; }
  setStat(html) { this.statEl.innerHTML = html; }
  toast(text, ms = 900) {
    this.toastEl.textContent = text; this.toastEl.style.opacity = '1';
    clearTimeout(this._toastTimer); this._toastTimer = setTimeout(() => { this.toastEl.style.opacity = '0'; }, ms);
  }
  flash() { this.flashEl.style.opacity = '0.3'; setTimeout(() => { this.flashEl.style.opacity = '0'; }, 120); }
  showOverlay(html) { this.overlayEl.innerHTML = html; this.overlayEl.classList.add('show'); }
  hideOverlay() { this.overlayEl.classList.remove('show'); this.overlayEl.innerHTML = ''; }
  /** get an element inside the current overlay */
  q(sel) { return this.overlayEl.querySelector(sel); }
  /** wire a button inside the current overlay */
  on(sel, fn) { const n = this.overlayEl.querySelector(sel); if (n) n.onclick = fn; return n; }
}