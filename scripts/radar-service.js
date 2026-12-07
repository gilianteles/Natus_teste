const http = require('node:http');
const { local } = require('../lib/radar');
const key = process.env.NATUS_RADAR_KEY;
if (!key || key.length < 32) throw new Error('Configure NATUS_RADAR_KEY com pelo menos 32 caracteres.');
http.createServer(async (req,res) => {
  res.setHeader('Content-Type','application/json');
  if (req.method !== 'POST' || req.url !== '/consulta' || req.headers.authorization !== 'Bearer '+key) {
    res.writeHead(403).end('{}'); return;
  }
  try {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 32768) { res.writeHead(413).end('{}'); return; }
    }
    const {action, params} = JSON.parse(body);
    res.end(JSON.stringify({result: await local(action, params)}));
  } catch (error) { res.end(JSON.stringify({error:error.message})); }
}).listen(process.env.PORT || 8787, process.env.HOST || '127.0.0.1');
