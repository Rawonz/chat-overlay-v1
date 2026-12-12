/** OBS "Tarayıcı Kaynağı" için yerel sunucu. Yalnızca bu bilgisayardan (127.0.0.1) erişilir. */
const http = require('http');
const fs = require('fs');
const path = require('path');

const FILES = {
  '/': ['obs.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/filter.js': ['filter.js', 'text/javascript'],
  '/render.js': ['render.js', 'text/javascript'],
  '/obs.js': ['obs.js', 'text/javascript']
};
const SHARED = ['fontSize', 'opacity', 'fadeSeconds', 'maxMessages', 'hideCommands', 'hideBots', 'bots', 'blockedWords',
  'blockedUsers', 'highlightWords', 'channels', 'theme', 'language', 'showEvents'];

function createObsServer(getConfig, onError) {
  let server = null, port = 0;
  const clients = new Set();
  const publicConfig = () => Object.fromEntries(SHARED.map((k) => [k, getConfig()[k]]));
  const write = (res, type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);

  function stop() {
    for (const c of clients) c.end();
    clients.clear();
    server?.close();
    server?.closeAllConnections?.();
    server = null;
  }

  function start(wanted) {
    stop();
    port = wanted;
    server = http.createServer((req, res) => {
      // Başka bir sitenin DNS hilesiyle chat'i okumasını engelle
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) { res.writeHead(403).end(); return; }
      const url = req.url.split('?')[0];
      if (url === '/events') {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store' });
        clients.add(res);
        write(res, 'config', publicConfig());
        req.on('close', () => clients.delete(res));
        return;
      }
      const file = FILES[url];
      if (!file) { res.writeHead(404).end(); return; }
      res.writeHead(200, { 'Content-Type': `${file[1]}; charset=utf-8`, 'Cache-Control': 'no-store' });
      res.end(fs.readFileSync(path.join(__dirname, 'renderer', file[0])));
    });
    server.on('error', (e) => { stop(); onError?.(e); });
    server.listen(port, '127.0.0.1');
  }

  const broadcast = (type, data) => { for (const c of clients) write(c, type, data); };
  return { start, stop, broadcast, sendConfig: () => broadcast('config', publicConfig()) };
}

module.exports = { createObsServer };
