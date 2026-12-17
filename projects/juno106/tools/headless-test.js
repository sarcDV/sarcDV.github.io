#!/usr/bin/env node
// Runs the in-page offline self-test in headless Chrome via CDP and writes
// demo/selftest.json + demo/ui.png. Also usable for arbitrary page checks.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { waitForDevtools, connectPage } from './cdp.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.CDP_PORT) || 9333;
const APP_PORT = Number(process.env.PORT) || 8099;
const url = process.argv[2] || `http://localhost:${APP_PORT}/?selftest=1`;
const shot = process.argv[3] || 'demo/ui.png';

const chrome = spawn('google-chrome', [
  '--headless=new',
  '--no-sandbox',
  '--disable-gpu',
  '--hide-scrollbars',
  '--mute-audio',
  '--autoplay-policy=no-user-gesture-required',
  `--remote-debugging-port=${PORT}`,
  `--user-data-dir=/tmp/opencode/chrome-cdp-${Date.now()}`,
  '--window-size=1680,1020',
  url,
], { stdio: ['ignore', 'ignore', 'pipe'] });

let stderr = '';
chrome.stderr.on('data', (d) => { stderr += d.toString(); });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

try {
  await waitForDevtools(PORT);
  const ws = await connectPage(PORT, 'localhost');

  ws.on('Runtime.consoleAPICalled', (p) => {
    const args = (p.args || []).map((a) => a.value ?? a.description ?? '').join(' ');
    console.log(`[console.${p.type}] ${args}`);
  });
  ws.on('Runtime.exceptionThrown', (p) => {
    console.log('[page error]', p.exceptionDetails?.exception?.description || p.exceptionDetails?.text);
  });

  await ws.send('Runtime.enable');
  await ws.send('Page.enable');

  let result = null;
  const deadline = Date.now() + 60000;
  while (Date.now() < deadline) {
    const r = await ws.send('Runtime.evaluate', {
      expression: `(() => {
        const box = document.getElementById('selftest');
        return {
          title: document.title,
          text: box ? box.textContent : null,
          state: document.readyState,
          fonts: document.fonts ? document.fonts.status : 'n/a',
        };
      })()`,
      returnByValue: true,
    });
    const v = r.result?.value;
    if (v) {
      if (v.title && /^(SELFTEST|PROBE)/.test(v.title)) {
        result = v;
        break;
      }
      if (v.text && /SELFTEST (ERROR|FAIL)/.test(v.text)) {
        result = v;
        break;
      }
    }
    await sleep(250);
  }

  // Give layout/paint a moment, then screenshot.
  await sleep(400);
  const png = await ws.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const target = path.resolve(root, shot);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, Buffer.from(png.data, 'base64'));

  let parsed = null;
  if (result?.text) {
    const m = result.text.match(/SELFTEST (\{[\s\S]*\})/);
    if (m) { try { parsed = JSON.parse(m[1]); } catch { /* keep raw */ } }
  }
  const report = {
    ok: !!parsed?.ok,
    title: result?.title,
    raw: result?.text,
    selftest: parsed,
    screenshot: path.relative(root, target),
  };
  fs.writeFileSync(path.join(root, 'demo', 'selftest.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  ws.close();
  if (!parsed?.ok) process.exitCode = 1;
} catch (err) {
  console.error('headless runner failed:', err.message);
  if (stderr) console.error(stderr.split('\n').slice(-12).join('\n'));
  process.exitCode = 1;
} finally {
  chrome.kill('SIGKILL');
}
