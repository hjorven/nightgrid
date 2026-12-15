// tiny DOM helpers (no innerHTML with style attributes: CSP style-src 'self', 03-design.md 8.9)
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}
export function $(sel: string, root: ParentNode = document): HTMLElement {
  return root.querySelector(sel) as HTMLElement;
}
export function setText(e: HTMLElement, s: string): void {
  if (e.textContent !== s) e.textContent = s;
}
export function setHTML(e: HTMLElement, s: string): void {
  if ((e as HTMLElement & { _h?: string })._h !== s) { e.innerHTML = s; (e as HTMLElement & { _h?: string })._h = s; }
}
export function toggle(e: HTMLElement, cls: string, on: boolean): void {
  if (e.classList.contains(cls) !== on) e.classList.toggle(cls, on);
}
export function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** press: click buys once; holding (400 ms without moving over 8 px) repeats every 150 ms, speeding up to 60 ms */
export function pressRepeat(btn: HTMLElement, fire: () => boolean | void, repeat = true): void {
  let timer = 0;
  let start: [number, number] | null = null;
  let repeating = false;
  let iv = 150;
  let suppressClick = false;
  const stop = (): void => {
    window.clearTimeout(timer); timer = 0; start = null; repeating = false;
    window.removeEventListener('pointerup', stop, true);
    window.removeEventListener('pointercancel', stop, true);
  };
  btn.addEventListener('pointerdown', (e) => {
    if (!repeat || e.button > 0) return;
    start = [e.clientX, e.clientY];
    iv = 150;
    // the list may be rebuilt while the finger is down: release anywhere stops the repeat
    window.addEventListener('pointerup', stop, true);
    window.addEventListener('pointercancel', stop, true);
    timer = window.setTimeout(function tick() {
      if (!btn.isConnected) { stop(); return; }
      repeating = true;
      suppressClick = true;
      const ok = fire();
      if (ok === false) { stop(); return; }
      iv = Math.max(60, iv * 0.85);
      timer = window.setTimeout(tick, iv);
    }, 400);
  });
  btn.addEventListener('pointermove', (e) => {
    if (start && !repeating && Math.hypot(e.clientX - start[0], e.clientY - start[1]) > 8) stop();
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, stop);
  btn.addEventListener('contextmenu', (e) => e.preventDefault());
  btn.addEventListener('click', (e) => {
    if (suppressClick) { suppressClick = false; e.preventDefault(); return; }
    fire();
  });
}
