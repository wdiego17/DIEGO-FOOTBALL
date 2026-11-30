const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3002;

const server = http.createServer((req, res) => {
  if (req.url === '/api/status') {
    res.writeHead(200, {'Content-Type':'application/json'});
    return res.end(JSON.stringify({
      projeto: 'DIEGO FOOTBALL',
      status: 'online',
      dados: 'aguardando integração gratuita'
    }));
  }

  let file = req.url === '/' ? 'index.html' : req.url.slice(1);
  file = path.join(__dirname, 'public', path.basename(file));

  if (!fs.existsSync(file)) {
    res.writeHead(404);
    return res.end('Página não encontrada');
  }

  res.writeHead(200, {
    'Content-Type': file.endsWith('.html') ? 'text/html; charset=utf-8' : 'text/plain'
  });
  res.end(fs.readFileSync(file));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('DIEGO FOOTBALL ONLINE');
  console.log('http://127.0.0.1:' + PORT);
});
