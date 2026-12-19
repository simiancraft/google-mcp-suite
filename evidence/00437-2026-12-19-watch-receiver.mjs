// Minimal webhook receiver: logs every request as one JSON line, answers 200 on the hook path.
import http from 'node:http';
import { appendFileSync } from 'node:fs';
const [port, logFile, hookPath] = [Number(process.argv[2]), process.argv[3], process.argv[4]];
http.createServer((req, res) => {
  let bytes = 0;
  req.on('data', (c) => { bytes += c.length; });
  req.on('end', () => {
    const h = {};
    for (const [k, v] of Object.entries(req.headers)) if (k.startsWith('x-goog-') || k === 'user-agent' || k === 'content-length') h[k] = v;
    const onHook = req.url === hookPath;
    appendFileSync(logFile, `${JSON.stringify({ at: new Date().toISOString(), method: req.method, onHook, path: onHook ? req.url : '(other)', bodyBytes: bytes, headers: h })}\n`);
    res.statusCode = onHook ? 200 : 404;
    res.end();
  });
}).listen(port, '127.0.0.1', () => console.log(`receiver on 127.0.0.1:${port}`));
