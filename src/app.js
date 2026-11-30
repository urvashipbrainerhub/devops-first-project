const http = require('node:http');

const startedAt = Date.now();
const version = process.env.APP_VERSION || require('../package.json').version;

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function createApp() {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');

    if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });

    switch (url.pathname) {
      case '/':
        return send(res, 200, { message: 'Hello from your first DevOps project!' });
      case '/health':
        return send(res, 200, { status: 'ok', uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) });
      case '/version':
        return send(res, 200, { version });
      default:
        return send(res, 404, { error: 'Not found' });
    }
  });
}

module.exports = { createApp };
