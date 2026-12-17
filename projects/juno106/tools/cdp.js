#!/usr/bin/env node
/**
 * Minimal Chrome DevTools Protocol client (no dependencies).
 * Node 20 has no global WebSocket, so this implements the small subset of
 * RFC 6455 needed to talk to Chrome: handshake, masked client frames and
 * server frame decoding (including continuation frames).
 */
import net from 'node:net';
import crypto from 'node:crypto';
import http from 'node:http';

function httpGetJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try { resolve(JSON.parse(body)); } catch (e) { reject(e); }
      });
    }).on('error', reject);
  });
}

export async function waitForDevtools(port, timeoutMs = 20000) {
  const start = Date.now();
  let lastErr;
  while (Date.now() - start < timeoutMs) {
    try {
      const v = await httpGetJson(`http://127.0.0.1:${port}/json/version`);
      if (v.webSocketDebuggerUrl) return v;
    } catch (e) { lastErr = e; }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw lastErr || new Error('devtools did not start');
}

export async function listPages(port) {
  return httpGetJson(`http://127.0.0.1:${port}/json/list`);
}

class WS {
  constructor(socket) {
    this.socket = socket;
    this.buffer = Buffer.alloc(0);
    this.fragments = [];
    this.fragOpcode = 0;
    this.handlers = new Map();
    this.nextId = 1;
    this.pending = new Map();
    this.closed = false;
    socket.on('data', (d) => this.onData(d));
    socket.on('close', () => { this.closed = true; });
  }

  static connect(url) {
    const u = new URL(url);
    return new Promise((resolve, reject) => {
      const key = crypto.randomBytes(16).toString('base64');
      const req = http.request({
        host: u.hostname,
        port: u.port || 80,
        path: u.pathname + u.search,
        headers: {
          Connection: 'Upgrade',
          Upgrade: 'websocket',
          'Sec-WebSocket-Version': '13',
          'Sec-WebSocket-Key': key,
        },
      });
      req.on('upgrade', (res, socket, head) => {
        const ws = new WS(socket);
        if (head && head.length) ws.onData(head);
        resolve(ws);
      });
      req.on('error', reject);
      req.end();
    });
  }

  onData(chunk) {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    for (;;) {
      if (this.buffer.length < 2) return;
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buffer.length < off + 2) return;
        len = this.buffer.readUInt16BE(off);
        off += 2;
      } else if (len === 127) {
        if (this.buffer.length < off + 8) return;
        const big = this.buffer.readBigUInt64BE(off);
        len = Number(big);
        off += 8;
      }
      let maskKey = null;
      if (masked) {
        if (this.buffer.length < off + 4) return;
        maskKey = this.buffer.subarray(off, off + 4);
        off += 4;
      }
      if (this.buffer.length < off + len) return;
      let payload = Buffer.from(this.buffer.subarray(off, off + len));
      this.buffer = this.buffer.subarray(off + len);
      if (maskKey) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= maskKey[i & 3];
      }

      if (opcode === 0x8) { this.close(); return; }
      if (opcode === 0x9) { this.writeFrame(0xa, payload); continue; }
      if (opcode === 0xa) continue;

      if (opcode === 0x0) {
        this.fragments.push(payload);
      } else {
        this.fragments = [payload];
        this.fragOpcode = opcode;
      }
      if (!fin) continue;
      const message = Buffer.concat(this.fragments).toString('utf8');
      this.fragments = [];
      if (this.fragOpcode === 0x1) this.onMessage(message);
    }
  }

  onMessage(text) {
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (msg.id !== undefined && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else resolve(msg.result);
      return;
    }
    if (msg.method) {
      const list = this.handlers.get(msg.method);
      if (list) for (const fn of list) fn(msg.params, msg.sessionId);
    }
  }

  on(method, fn) {
    if (!this.handlers.has(method)) this.handlers.set(method, []);
    this.handlers.get(method).push(fn);
  }

  writeFrame(opcode, payload) {
    if (this.closed) return;
    const mask = crypto.randomBytes(4);
    const masked = Buffer.from(payload);
    for (let i = 0; i < masked.length; i++) masked[i] ^= mask[i & 3];
    let header;
    if (masked.length < 126) {
      header = Buffer.from([0x80 | opcode, 0x80 | masked.length]);
    } else if (masked.length < 65536) {
      header = Buffer.alloc(4);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 126;
      header.writeUInt16BE(masked.length, 2);
    } else {
      header = Buffer.alloc(10);
      header[0] = 0x80 | opcode;
      header[1] = 0x80 | 127;
      header.writeBigUInt64BE(BigInt(masked.length), 2);
    }
    this.socket.write(Buffer.concat([header, mask, masked]));
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.writeFrame(0x1, Buffer.from(JSON.stringify(payload), 'utf8'));
    });
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.writeFrame(0x8, Buffer.alloc(0)); } catch { /* ignore */ }
    this.socket.destroy();
  }
}

export async function connectPage(port, urlIncludes = '') {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    const pages = await listPages(port).catch(() => []);
    const page = pages.find((p) => p.type === 'page' && (!urlIncludes || p.url.includes(urlIncludes)));
    if (page) return WS.connect(page.webSocketDebuggerUrl);
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('no matching page target');
}

export { WS };
