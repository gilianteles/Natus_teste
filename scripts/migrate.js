require('../lib/tz');
const fs = require('fs'), path = require('path');
const { getPool } = require('../lib/db');
(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  await getPool().query(sql);
  const dir = path.join(__dirname, '..', 'db', 'migrations');
  for (const f of fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort()) await getPool().query(fs.readFileSync(path.join(dir,f),'utf8'));
  console.log('Schema aplicado com sucesso.');
  await getPool().end();
})().catch(e => { console.error('Falha na migração:', e.message);
  if (/DATABASE_URL|POSTGRES_URL/.test(e.message)) {
    console.error('Crie o arquivo .env na pasta natus (copie de .env.example) e informe DATABASE_URL,');
    console.error('ou defina a variavel no terminal antes de rodar: $env:DATABASE_URL = "postgres://..."');
  }
  process.exit(1);
});
