const http = require('node:http');

const startedAt = Date.now();
const version = process.env.APP_VERSION || require('../package.json').version;

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

// environment: which copy of the app this is ("staging", "production" or "local").
// Render sets APP_ENV on each service; nothing set means you're running it yourself.
function createApp({ environment = process.env.APP_ENV || 'local' } = {}) {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');

    if (req.method !== 'GET') return send(res, 405, { error: 'Method not allowed' });

    switch (url.pathname) {
      case '/':
        return send(res, 200, { message: 'Hello from your first DevOps project!', environment });
      case '/health':
        return send(res, 200, { status: 'ok', uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000) });
      case '/version':
        return send(res, 200, { version, environment });
      default:
        return send(res, 404, { error: 'Not found' });
    }
  });
}

module.exports = { createApp };
