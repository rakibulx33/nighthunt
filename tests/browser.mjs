// Helper: drive headless Chromium over the DevTools protocol (no extra dependency).
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { WebSocket } from 'ws';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BIN = process.env.CHROMIUM || 'chromium-browser';

export async function launch(w = 844, h = 390, bin = BIN, extra = []) {
  const dir = mkdtempSync(path.join(tmpdir(), 'nhc-'));
  const proc = spawn(bin, ['--headless=new', '--no-sandbox', '--disable-gpu', '--mute-audio', '--disable-dev-shm-usage', '--no-first-run', '--autoplay-policy=no-user-gesture-required', '--remote-debugging-port=0', ...extra, '--user-data-dir=' + dir, `--window-size=${w},${h}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let err = '';
  const wsUrl = await new Promise((r, j) => {
    const t = setTimeout(() => j(new Error('chromium did not start:\n' + err.slice(-800))), 40000);
    proc.stderr.on('data', (d) => { err += d; const m = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(err); if (m) { clearTimeout(t); r(m[1]); } });
    proc.on('exit', () => j(new Error('chromium exited:\n' + err.slice(-800))));
  });
  const pages = [];
  return {
    async page(url, pw = w, ph = h, dpr = 2) {
      const t = await (await fetch(`http://127.0.0.1:${wsUrl}/json/new?about:blank`, { method: 'PUT' })).json();
      const ws = new WebSocket(t.webSocketDebuggerUrl, { perMessageDeflate: false }); await new Promise((r) => ws.on('open', r));
      let id = 0; const wait = new Map(), errors = [];
      ws.on('message', (d) => {
        const m = JSON.parse(d);
        if (m.id) { wait.get(m.id)?.(m); wait.delete(m.id); }
        if (m.method === 'Fetch.requestPaused' && pg.fetchFn) cmd('Fetch.fulfillRequest', { requestId: m.params.requestId, ...pg.fetchFn(m.params) });
        if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text);
        if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value || a.description).join(' '));
      });
      const cmd = (method, params = {}) => new Promise((r, j) => { const k = ++id; wait.set(k, (m) => (m.error ? j(new Error(method + ': ' + m.error.message)) : r(m.result))); ws.send(JSON.stringify({ id: k, method, params })); });
      await cmd('Runtime.enable'); await cmd('Page.enable');
      await cmd('Emulation.setDeviceMetricsOverride', { width: pw, height: ph, deviceScaleFactor: dpr, mobile: true });
      await cmd('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 });
      await cmd('Page.navigate', { url }); await sleep(1200);
      const pg = {
        errors, cmd, onFetch: (f) => { pg.fetchFn = f; },
        eval: async (e) => { const r = await cmd('Runtime.evaluate', { expression: e, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed'); return r.result.value; },
        shot: async (f) => { const r = await cmd('Page.captureScreenshot', { format: 'png' }); writeFileSync(f, Buffer.from(r.data, 'base64')); },
        touch: (type, pts) => cmd('Input.dispatchTouchEvent', { type, touchPoints: pts.map(([x, y, i = 0]) => ({ x, y, id: i })) }),
        tap: async (sel) => { const b = await pg.eval(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`); await pg.touch('touchStart', [b]); await sleep(60); await pg.touch('touchEnd', []); await sleep(150); },
        until: async (e, ms = 15000) => { const t = Date.now(); while (!(await pg.eval(e))) { if (Date.now() - t > ms) throw new Error('timed out: ' + e); await sleep(100); } },
      };
      pages.push(pg); return pg;
    },
    close: () => proc.kill(),
  };
}
