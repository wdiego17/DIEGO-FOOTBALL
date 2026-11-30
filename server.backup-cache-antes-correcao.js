const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = 3002;

const ligas = [
  ['Brasileirão A', 'bra.1'],
  ['Brasileirão B', 'bra.2'],
  ['Premier League', 'eng.1'],
  ['Championship', 'eng.2'],
  ['La Liga', 'esp.1'],
  ['Segunda Divisão Espanhola', 'esp.2'],
  ['Italiano', 'ita.1'],
  ['Italiano Série B', 'ita.2'],
  ['Bundesliga', 'ger.1'],
  ['Bundesliga 2', 'ger.2'],
  ['Francês', 'fra.1'],
  ['Francês Ligue 2', 'fra.2'],
  ['Champions League', 'uefa.champions'],
  ['Europa League', 'uefa.europa'],
  ['Conference League', 'uefa.europa.conf'],
  ['Português', 'por.1'],
  ['Holandês', 'ned.1'],
  ['Belga', 'bel.1'],
  ['Escocês', 'sco.1'],
  ['Turco', 'tur.1'],
  ['Grego', 'gre.1'],
  ['Argentino', 'arg.1'],
  ['Mexicano', 'mex.1'],
  ['MLS Estados Unidos', 'usa.1'],
  ['Arábia Saudita', 'ksa.1'],
  ['Japonês', 'jpn.1'],
  ['Sul-Coreano', 'kor.1'],
  ['Austrália', 'aus.1'],
  ['Libertadores', 'conmebol.libertadores'],
  ['Sul-Americana', 'conmebol.sudamericana']
];

let cache = new Map();

async function buscarComTentativas(url) {
  let ultimoErro;
  for (let tentativa = 1; tentativa <= 3; tentativa++) {
    try {
      const resposta = await fetch(url, {
        signal: AbortSignal.timeout(20000),
        headers: {'User-Agent': 'Mozilla/5.0 DIEGO-FOOTBALL'}
      });
      if (!resposta.ok) throw new Error('HTTP ' + resposta.status);
      return await resposta.json();
    } catch (erro) {
      ultimoErro = erro;
      await new Promise(r => setTimeout(r, tentativa * 700));
    }
  }
  throw ultimoErro;
}

async function buscarJogos(data) {
  if (cache.has(data)) return cache.get(data);

  const resultados = await Promise.all(ligas.map(async ([nome, codigo]) => {
    try {
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${codigo}/scoreboard?dates=${data}`;
      const json = await buscarComTentativas(url);

      return (json.events || []).map(jogo => {
        const competidores = jogo.competitions?.[0]?.competitors || [];
        const casa = competidores.find(t => t.homeAway === 'home');
        const fora = competidores.find(t => t.homeAway === 'away');

        if (!casa || !fora) return null;

        return {
          id: jogo.id,
          campeonato: nome,
          partida: jogo.name,
          data: jogo.date,
          estadio: jogo.competitions?.[0]?.venue?.fullName || 'Não informado',
            arbitro: (jogo.competitions?.[0]?.officials || [])
              .map(o => o.displayName || o.fullName)
              .filter(Boolean).join(', ') || 'Não informado',
          status: jogo.status?.type?.description || 'Agendado',
          situacao: jogo.status?.type?.state || 'pre',
          mandante: {
            nome: casa.team.displayName,
            escudo: casa.team.logo,
            placar: casa.score ?? null,
            forma: casa.form || ''
          },
          visitante: {
            nome: fora.team.displayName,
            escudo: fora.team.logo,
            placar: fora.score ?? null,
            forma: fora.form || ''
          }
        };
      }).filter(Boolean);
    } catch (erro) {
      console.log('Falha em', nome, erro.message);
      return [];
    }
  }));

  const jogos = [...new Map(resultados.flat().map(j => [j.id, j])).values()];
  if (jogos.length > 0) cache.set(data, jogos);

  setTimeout(() => cache.delete(data), 60000);

  return jogos;
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');

  if (req.url.startsWith('/api/status')) {
    res.writeHead(200, {'Content-Type':'application/json'});
    return res.end(JSON.stringify({
      projeto: 'DIEGO FOOTBALL',
      status: 'online',
      fonte: 'ESPN pública'
    }));
  }

  if (req.url.startsWith('/api/jogos')) {
    try {
      const url = new URL(req.url, 'http://localhost');
      const data = url.searchParams.get('data') ||
        new Date().toISOString().slice(0,10).replace(/-/g,'');

      if (!/^\d{8}$/.test(data)) {
        res.writeHead(400, {'Content-Type':'application/json'});
        return res.end(JSON.stringify({erro:'Data inválida'}));
      }

      const jogos = await buscarJogos(data);

      res.writeHead(200, {'Content-Type':'application/json'});
      return res.end(JSON.stringify({
        sucesso: true,
        data,
        total: jogos.length,
        jogos
      }));
    } catch (erro) {
      res.writeHead(500, {'Content-Type':'application/json'});
      return res.end(JSON.stringify({erro:erro.message}));
    }
  }

  let arquivo = req.url.split('?')[0];
  if (arquivo === '/') arquivo = '/index.html';

  const nome = path.basename(arquivo);
  const file = path.join(__dirname, 'public', nome);

  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404);
    return res.end('Página não encontrada');
  }

  const tipos = {
    '.html':'text/html; charset=utf-8',
    '.css':'text/css',
    '.js':'application/javascript',
    '.png':'image/png',
    '.jpg':'image/jpeg',
    '.svg':'image/svg+xml'
  };

  res.writeHead(200, {
    'Content-Type': tipos[path.extname(file)] || 'application/octet-stream'
  });

  res.end(fs.readFileSync(file));
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('DIEGO FOOTBALL ONLINE');
  console.log('http://127.0.0.1:' + PORT);
});
