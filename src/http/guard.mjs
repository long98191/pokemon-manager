// Request guards for the local career server.
//
// The server binds to 127.0.0.1, but any web page open in the same browser can
// still send requests to it. Two checks close that gap:
// - Host must be a loopback name for the configured port, which blocks DNS
//   rebinding (an attacker domain resolving to 127.0.0.1).
// - State-changing requests must be JSON and, when the browser sends an Origin,
//   come from the app's own origin. A cross-site page cannot send
//   `Content-Type: application/json` without a CORS preflight, which this
//   server never approves, so forged `text/plain` or form posts are rejected.

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const LOOPBACK_HOSTS = ['127.0.0.1', 'localhost', '[::1]'];
const SAFE_METHODS = new Set(['GET', 'HEAD']);

export function allowedHosts(port) {
  return new Set(LOOPBACK_HOSTS.map(h => `${h}:${port}`));
}

export function checkRequest(req, port) {
  const hosts = allowedHosts(port);
  const host = String(req.headers.host || '').toLowerCase();
  if (!hosts.has(host)) throw new HttpError(403, 'Forbidden host');
  if (SAFE_METHODS.has(req.method)) return;
  const origin = req.headers.origin;
  if (origin !== undefined && !hosts.has(String(origin).toLowerCase().replace(/^http:\/\//, ''))) {
    throw new HttpError(403, 'Cross-origin request rejected');
  }
  const type = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (type !== 'application/json') throw new HttpError(415, 'Content-Type must be application/json');
}

export async function readJson(req, limit) {
  let body = '';
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new HttpError(413, 'Request too large');
  }
  try {
    return JSON.parse(body);
  } catch {
    throw new HttpError(400, 'Request body is not valid JSON');
  }
}

// Plain Error is how the controller, career and validators report a rejected
// request (bad team, wrong phase, unknown action). Built-in error subclasses
// such as TypeError or ReferenceError indicate a server bug instead.
export function errorStatus(error) {
  if (error instanceof HttpError) return error.status;
  if (error && error.constructor === Error) return 400;
  return 500;
}
