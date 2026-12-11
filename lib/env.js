// Carrega variáveis de um arquivo .env local (sem sobrescrever o ambiente).
// Na Vercel as variáveis já vêm do painel; o arquivo .env serve para `npm run db:migrate`,
// `npm run db:seed`, `npm run db:import` e `npm run dev` na máquina do desenvolvedor.
const fs = require('fs'), path = require('path');

function carregarEnv(arquivo) {
  const destino = arquivo || path.join(__dirname, '..', '.env');
  let texto;
  try { texto = fs.readFileSync(destino, 'utf8'); } catch (_) { return false; }
  for (const linha of texto.split(/\r?\n/)) {
    const m = linha.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    const chave = m[1];
    if (Object.prototype.hasOwnProperty.call(process.env, chave)) continue;
    let valor = (m[2] || '').trim();
    if ((valor.startsWith('"') && valor.endsWith('"')) || (valor.startsWith("'") && valor.endsWith("'"))) {
      valor = valor.slice(1, -1);
    } else {
      valor = valor.replace(/\s+#.*$/, '').trim();
    }
    process.env[chave] = valor;
  }
  return true;
}

carregarEnv();
module.exports = { carregarEnv };
