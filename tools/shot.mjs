#!/usr/bin/env node
// Plays the game in a headless Chromium and saves screenshots. No packages needed:
// it talks to the browser over its debugging port.
// Usage: node tools/shot.mjs [output folder] [title garage fight …]   CHROME=/path to pick a browser
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const [folder = join(root, 'docs'), ...only] = process.argv.slice(2);
const sleep = ms => new Promise(r => setTimeout(r, ms));

function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const base = join(homedir(), '.cache/ms-playwright');
  for (const dir of existsSync(base) ? readdirSync(base).sort().reverse() : []) {
    const file = join(base, dir, 'chrome-headless-shell-linux64/chrome-headless-shell');
    if (existsSync(file)) return file;
  }
  throw new Error('No browser found. Run `npx playwright install chromium` or set CHROME.');
}

export async function open({ width = 1280, height = 720, port = 8100 + Math.floor(Math.random() * 800) } = {}) {
  const server = spawn(process.execPath, [join(root, 'tools/serve.mjs'), String(port)], { stdio: 'ignore' });
  const home = mkdtempSync(join(tmpdir(), 'robo-shot-'));
  const chrome = spawn(findChrome(), ['--headless', '--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist',
    '--hide-scrollbars', '--remote-debugging-port=0', `--user-data-dir=${home}`, `--window-size=${width},${height}`, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'], detached: true });
  const close = async () => {
    const gone = new Promise(r => chrome.once('exit', r));
    // The whole group at once: a software-rendering browser is slow to leave on its own.
    if (chrome.exitCode === null) { try { process.kill(-chrome.pid, 'SIGKILL'); await gone; } catch { /* already gone */ } }
    server.kill();
    rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
  const abort = () => { close(); process.exit(1); };
  process.once('SIGTERM', abort); process.once('SIGINT', abort);
  try {
    const debug = await new Promise((ok, no) => {
      let text = '';
      chrome.stderr.on('data', d => { text += d; const m = /ws:\/\/[^/]+/.exec(text); if (m) ok(m[0].replace('ws', 'http')); });
      chrome.on('exit', () => no(new Error(`Browser stopped: ${text.slice(-400)}`)));
    });
    const [target] = (await (await fetch(`${debug}/json`)).json()).filter(t => t.type === 'page');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let id = 0;
    const waiting = new Map(), problems = [];
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); }
      else if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
      else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) problems.push(m.params.args.map(a => a.value ?? a.description).join(' '));
    };
    const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++id, { ok, no }); ws.send(JSON.stringify({ id, method, params })); });
    await send('Runtime.enable'); await send('Page.enable');
    const page = {
      problems, close, send,
      async eval(expression) {
        const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
        return r.result.value;
      },
      async until(expression, ms = 60000) {
        const end = Date.now() + ms;
        while (!(await page.eval(expression))) { if (Date.now() > end) throw new Error(`Timed out: ${expression}`); await sleep(40); }
      },
      click: text => page.eval(`(() => { const b = [...document.querySelectorAll('button')].find(b => b.textContent.includes(${JSON.stringify(text)})); if (!b) throw new Error('No button ' + ${JSON.stringify(text)}); b.click(); })()`),
      key: (code, down) => send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code, key: code.replace('Key', '').toLowerCase() }),
      size: (w, h, mobile = false) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile }),
      async goto(query = '') {
        await send('Page.navigate', { url: `http://127.0.0.1:${port}/${query}` });
        await sleep(200);
        await page.until(`document.body?.dataset.screen === 'title'`);
      },
      async save(file) { writeFileSync(file, Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64')); console.log(file); },
    };
    for (let i = 0; ; i++) { try { await fetch(`http://127.0.0.1:${port}/`); break; } catch (e) { if (i > 50) throw e; await sleep(100); } }
    await page.size(width, height);
    return page;
  } catch (err) { await close(); throw err; }
}

const SHOTS = {
  async title(page, out) { await sleep(1500); await page.save(out); },
  async garage(page, out) {
    await page.click('Practice vs AI'); await page.click('Taylor');
    await page.eval(`document.querySelectorAll('.tab')[1].click()`);
    await sleep(1200);
    // Rest the pointer on another gun, so the comparison shows.
    await page.eval(`[...document.querySelectorAll('.part')].find(p => p.getAttribute('aria-pressed') === 'false').focus()`);
    await sleep(800);
    await page.save(out);
  },
  /** Practice only: the Easy / Normal / Hard choice above the commanders. */
  async difficulty(page, out) { await page.click('Practice vs AI'); await sleep(1200); await page.save(out); },
  /** A real practice fight, played with real key events. Small while playing, because software rendering is slow. */
  async fight(page, out) {
    await page.size(320, 180);
    await page.click('Practice vs AI'); await page.click('Taylor'); await page.click('Fight');
    await page.until(`document.querySelector('.call')?.textContent === 'Fight!'`);
    await page.key('KeyD', true); await page.key('KeyJ', true);
    await sleep(1500);
    await page.key('KeyD', false);
    await page.key('KeyL', true); await page.key('KeyL', false);
    // Wait for a warning on screen (a bomb or a charge on its way), then go to full size for the picture.
    const busy = `document.querySelector('.note.danger') && !document.querySelector('.call').textContent`;
    await page.until(busy, 25000).catch(() => {});
    await page.size(1280, 720);
    await sleep(300);
    await page.until(`document.querySelectorAll('.pop').length || ${busy}`, 12000).catch(() => {});
    await page.save(out);
    await page.key('KeyJ', false);
  },
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(folder, { recursive: true });
  await Promise.all((only.length ? only : Object.keys(SHOTS)).map(async name => {
    const page = await open();
    try {
      await page.goto('?quality=high');
      await SHOTS[name](page, join(folder, `${name}.png`));
      if (page.problems.length) { console.error(`${name}: browser reported\n  ${[...new Set(page.problems)].join('\n  ')}`); process.exitCode = 1; }
    } finally { await page.close(); }
  }));
}
