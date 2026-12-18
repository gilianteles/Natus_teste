import '../lib/env.js'; // Carrega o .env local antes de ler DATABASE_URL.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';

const { Pool } = pg;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sqlitePath = path.resolve(process.argv[2] || path.join(root, 'data', 'sus.sqlite'));
const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL;
if (!connectionString) throw new Error('Configure DATABASE_URL ou POSTGRES_URL antes de importar.');
if (!fs.existsSync(sqlitePath)) throw new Error(`Índice SQLite não encontrado: ${sqlitePath}. Gere-o primeiro com o importador DATASUS.`);

const allowed = ['sus_packages','sus_procedimentos','sus_pa_regras','sus_cids','sus_cbos','sus_rubricas','sus_pacbo','sus_pacid','sus_papa','sus_pasrv','sus_servicos','sus_municipios'];
const sqlite = new DatabaseSync(sqlitePath, { readOnly: true });
const local = /localhost|127\.0\.0\.1/.test(connectionString);
const pool = new Pool({ connectionString, max: 2, ssl: local || /sslmode=disable/.test(connectionString) ? false : { rejectUnauthorized: false } });
const ident = s => '"' + String(s).replace(/"/g, '""') + '"';
const pgType = t => /INT/i.test(t) ? 'BIGINT' : /REAL|FLOA|DOUB|NUM|DEC/i.test(t) ? 'DOUBLE PRECISION' : 'TEXT';

try {
  await pool.query('CREATE TABLE IF NOT EXISTS natus_radar_imports (id BIGSERIAL PRIMARY KEY, started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), finished_at TIMESTAMPTZ, status TEXT NOT NULL, details JSONB NOT NULL DEFAULT \'{}\'::jsonb)');
  const job = await pool.query("INSERT INTO natus_radar_imports(status,details) VALUES('running','{}'::jsonb) RETURNING id");
  const counts = {};
  let jobId = null;
  jobId = job.rows[0].id;
  for (const table of allowed) {
    const exists = sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table);
    if (!exists) { counts[table] = 0; continue; }
    const cols = sqlite.prepare(`PRAGMA table_info(${ident(table)})`).all();
    if (!cols.length) continue;
    const pks = cols.filter(c => c.pk > 0).sort((a,b) => a.pk-b.pk).map(c => c.name);
    const definitions = cols.map(c => `${ident(c.name)} ${pgType(c.type)}`);
    if (pks.length) definitions.push(`PRIMARY KEY (${pks.map(ident).join(',')})`);
    await pool.query(`CREATE TABLE IF NOT EXISTS ${ident(table)} (${definitions.join(',')})`);
    // Evoluções aditivas: garante que colunas novas do pacote sejam incorporadas sem apagar dados existentes.
    for (const c of cols) await pool.query(`ALTER TABLE ${ident(table)} ADD COLUMN IF NOT EXISTS ${ident(c.name)} ${pgType(c.type)}`);
    const rows = sqlite.prepare(`SELECT * FROM ${ident(table)}`).all();
    const names = cols.map(c => c.name);
    const chunkSize = 250;
    for (let start = 0; start < rows.length; start += chunkSize) {
      const chunk = rows.slice(start, start + chunkSize);
      const params = []; const valueGroups = [];
      chunk.forEach((row, ri) => {
        const vals = names.map((name, ci) => { params.push(row[name] == null ? null : row[name]); return `$${params.length}`; });
        valueGroups.push(`(${vals.join(',')})`);
      });
      let sql = `INSERT INTO ${ident(table)} (${names.map(ident).join(',')}) VALUES ${valueGroups.join(',')}`;
      if (pks.length) {
        const updates = names.filter(n => !pks.includes(n)).map(n => `${ident(n)}=EXCLUDED.${ident(n)}`);
        sql += updates.length ? ` ON CONFLICT (${pks.map(ident).join(',')}) DO UPDATE SET ${updates.join(',')}` : ` ON CONFLICT (${pks.map(ident).join(',')}) DO NOTHING`;
      }
      await pool.query(sql, params);
    }
    counts[table] = rows.length;
  }
  await pool.query("CREATE INDEX IF NOT EXISTS idx_natus_radar_proc_cmp_desc ON sus_procedimentos (competencia, descricao)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_natus_radar_proc_codigo_cmp ON sus_procedimentos (codigo, competencia)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_natus_radar_proc_norm ON sus_procedimentos (competencia, descricao_norm)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_natus_radar_cids_current_norm ON sus_cids (is_current, descricao_norm)");
  await pool.query("CREATE INDEX IF NOT EXISTS idx_natus_radar_municipios_uf_nome ON sus_municipios (uf, nome_norm)");
  await pool.query("UPDATE natus_radar_imports SET finished_at=NOW(), status='success', details=$1::jsonb WHERE id=$2", [JSON.stringify({sqlitePath,counts}),job.rows[0].id]);
  console.log('Importação SIGTAP → PostgreSQL concluída.');
  for (const [name,count] of Object.entries(counts)) console.log(`${name}: ${count.toLocaleString('pt-BR')} registros`);
} catch (error) {
  await pool.query("UPDATE natus_radar_imports SET finished_at=NOW(), status='error', details=$1::jsonb WHERE id=$2", [JSON.stringify({message:error.message}), jobId]).catch(()=>{});
  throw error;
} finally { sqlite.close(); await pool.end(); }
