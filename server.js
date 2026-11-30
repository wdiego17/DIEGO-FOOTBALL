const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3002;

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
 ['Suíço','sui.1'],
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


const historicoCache = new Map();

async function buscarHistorico(liga, id, dataJogo) {
  const chave = liga + ':' + id;
  try {
    let dados = historicoCache.get(chave);

    if (!dados) {
      const url = `https://site.api.espn.com/apis/site/v2/sports/soccer/${liga}/teams/${id}/schedule`;
      const json = await buscarComTentativas(url);

      dados = (json.events || []).map(e => {
        const c = e.competitions?.[0];
        const times = c?.competitors || [];
        const casa = times.find(t => t.homeAway === 'home');
        const fora = times.find(t => t.homeAway === 'away');

        const gols = t => {
          const v = t?.score;
          const n = Number(typeof v === 'object' ? v?.value : v);
          return v == null || !Number.isFinite(n) ? null : n;
        };

        if (!casa || !fora) return null;

        // Só considerar partidas oficialmente finalizadas
        const finalizado =
          e.status?.type?.completed === true ||
          c?.status?.type?.completed === true;

        if (!finalizado) return null;
        const gc = gols(casa), gf = gols(fora);
        if (gc === null || gf === null) return null;

        return {
          data: e.date,
          casa: String(casa.team.id),
          fora: String(fora.team.id),
          gc, gf
        };
      }).filter(Boolean);

      historicoCache.set(chave, dados);
    }

    return dados
      .filter(j => j.data < dataJogo)
      .sort((a,b) => b.data.localeCompare(a.data))
      .slice(0,10)
      .map(j => ({
        feitos: j.casa === String(id) ? j.gc : j.gf,
        sofridos: j.casa === String(id) ? j.gf : j.gc
      }));
  } catch(e) {
    console.log('Histórico indisponível:', id, e.message);
    return [];
  }
}

function calcularAnalise(casa, fora) {
  if (casa.length < 3 || fora.length < 3) return null;

  const media = (arr, campo) =>
    arr.reduce((s,j)=>s+j[campo],0)/arr.length;

  const lc = Math.max(.1, Math.min(5,
    (media(casa,'feitos')+media(fora,'sofridos'))/2));
  const lf = Math.max(.1, Math.min(5,
    (media(fora,'feitos')+media(casa,'sofridos'))/2));

  const pois = (l,n) => {
    let p=Math.exp(-l);
    for(let i=1;i<=n;i++) p*=l/i;
    return p;
  };

  let casaV=0, empate=0, foraV=0;
  let ambas=0, over05=0, over15=0, over25=0, over35=0;

  for(let x=0;x<=10;x++) {
    for(let y=0;y<=10;y++) {
      const p=pois(lc,x)*pois(lf,y);
      if(x>y)casaV+=p;
      else if(x===y)empate+=p;
      else foraV+=p;
      if(x>0&&y>0)ambas+=p;
      if(x+y>=1)over05+=p;
      if(x+y>=2)over15+=p;
      if(x+y>=3)over25+=p;
      if(x+y>=4)over35+=p;
    }
  }

  const pct=n=>Math.round(n*100);
  return {
    'Vitória mandante':pct(casaV),
    'Empate':pct(empate),
    'Vitória visitante':pct(foraV),
    'Mais de 0.5 gols':pct(over05),
    'Mais de 1.5 gols':pct(over15),
    'Mais de 2.5 gols':pct(over25),
    'Mais de 3.5 gols':pct(over35),
    'Ambas marcam':pct(ambas),
    medias:{
      golsMandante:media(casa,'feitos').toFixed(2),
      golsSofridosMandante:media(casa,'sofridos').toFixed(2),
      golsVisitante:media(fora,'feitos').toFixed(2),
      golsSofridosVisitante:media(fora,'sofridos').toFixed(2)
    },
    amostra:{mandante:casa.length,visitante:fora.length},
    modelo:'Poisson com últimos jogos'
  };
}

async function buscarJogos(data, forcar = false) {
    if (!forcar && cache.has(data)) return cache.get(data);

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
 id: casa.team.id,
            nome: casa.team.displayName,
            escudo: casa.team.logo,
            placar: casa.score ?? null,
            forma: casa.form || ''
          },
          visitante: {
 id: fora.team.id,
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
  
    await Promise.all(jogos.map(async j => {
      const liga = ligas.find(x => x[0] === j.campeonato);
      if (!liga || !j.mandante.id || !j.visitante.id) return;

      const [hc, hf] = await Promise.all([
        buscarHistorico(liga[1], j.mandante.id, j.data),
        buscarHistorico(liga[1], j.visitante.id, j.data)
      ]);

      j.probabilidades = calcularAnalise(hc, hf);
    }));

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

      const forcar = url.searchParams.has('atualizar');
      const jogos = await buscarJogos(data, forcar);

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
