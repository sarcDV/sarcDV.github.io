#!/usr/bin/env node
// Zero-dependency static server with correct MIME types for ES modules and
// AudioWorklet loading.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT) || 8099;
const host = process.env.HOST || 'localhost';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.wav': 'audio/wav',
  '.ico': 'image/x-icon',
};

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';
    const file = path.resolve(root, `.${pathname}`);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.readFile(file, (err, data) => {
      if (err) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(data);
    });
  } catch {
    res.writeHead(400);
    res.end('Bad request');
  }
});

server.listen(port, host, () => {
  console.log(`JUNO-106 running at http://${host}:${port}`);
  if (host !== 'localhost' && host !== '127.0.0.1') {
    console.log(
      'Note: browsers block AudioWorklet and Web MIDI on plain HTTP LAN ' +
      'addresses. Open the page via localhost (e.g. an SSH tunnel) or HTTPS ' +
      'for sound; the interface alone will load, but stay silent.',
    );
  }
});
