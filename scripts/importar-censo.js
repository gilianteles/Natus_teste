/* Importa o Censo 2.0 (UTIN 1, 2, 3, UCINCA e UCINCO) para o Natus. O Censo prevalece nesses setores.
 *   node scripts/importar-censo.js             simulação: mostra o resultado e desfaz tudo
 *   node scripts/importar-censo.js --gravar    grava
 * Use só na virada: rodar depois que a equipe já estiver lançando no Natus apaga esses lançamentos.
 */
require('../lib/env');
const fs = require('fs'), path = require('path');
const { transacao } = require('../lib/db');
const D = require('./censo-dados.json');
const GRAVAR = process.argv.includes('--gravar');
const SIMULACAO = new Error('simulacao');
const SETORES = ['UTIN 1', 'UTIN 2', 'UTIN 3', 'UCINCA', 'UCINCO'];
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f.\s]/g, '').toUpperCase();
const numero = s => Number((String(s).match(/(\d+)\s*$/) || [])[1]);

async function importar(c) {
  const q = async (sql, v) => (await c.query(sql, v)).rows;
  const colunas = async t => (await q('SELECT column_name FROM information_schema.columns WHERE table_name=$1', [t])).map(r => r.column_name);
  // grava tudo em um único comando por tabela (rápido e menos sujeito a queda de conexão)
  async function gravar(tabela, linhas, chave) {
    if (!linhas.length) return;
    const existe = await colunas(tabela);
    const cols = Object.keys(linhas[0]).filter(k => existe.includes(k));
    const acao = chave ? `(${chave}) DO UPDATE SET ` + cols.filter(k => k !== chave).map(k => `${k}=EXCLUDED.${k}`).join(',') : 'DO NOTHING';
    await q(`INSERT INTO ${tabela} (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::${tabela}, $1::jsonb) ON CONFLICT ${acao}`, [JSON.stringify(linhas)]);
  }

  const setores = new Map((await q('SELECT nome_setor FROM setores')).map(r => [norm(r.nome_setor), r.nome_setor]));
  const faltam = SETORES.filter(s => !setores.has(norm(s)));
  if (faltam.length) throw new Error('Setores não cadastrados no Natus: ' + faltam.join(', '));
  const setor = s => setores.get(norm(s));
  const nomes = SETORES.map(setor);
  const backup = {};

  // 1. retira do Natus as internações desses setores que não vieram do Censo
  const idsCenso = D.internacoes.map(i => i.id_internacao);
  const antigas = await q(`SELECT i.*, p.nome AS nome_paciente FROM internacoes i JOIN pacientes p USING (id_paciente)
    WHERE i.setor_nome = ANY($1) AND NOT (i.id_internacao = ANY($2))`, [nomes, idsCenso]);
  const idsAntigas = antigas.map(i => i.id_internacao);
  backup.internacoes = antigas;
  async function apagar(tabela, onde, ids) {
    if (!(await q('SELECT to_regclass($1) AS t', [tabela]))[0].t) return;
    const r = await q(`DELETE FROM ${tabela} WHERE ${onde} RETURNING *`, [ids]);
    if (r.length) backup[tabela] = (backup[tabela] || []).concat(r);
  }
  await apagar('nascimentos', 'id_parto IN (SELECT id_parto FROM partos WHERE id_internacao_mae = ANY($1))', idsAntigas);
  await apagar('partos', 'id_internacao_mae = ANY($1)', idsAntigas);
  await apagar('altas_binomio', 'id_internacao_mae = ANY($1) OR id_internacao_rn = ANY($1)', idsAntigas);
  for (const t of ['exames_internacao', 'ficha_alertas', 'movimentacoes', 'contato_pele_pele', 'indicadores_leito',
    'regulacao_cards', 'evolucoes_soap', 'prescricoes', 'trocas_leito']) await apagar(t, 'id_internacao = ANY($1)', idsAntigas);
  const nRemovidas = idsAntigas.length;
  if (nRemovidas) await q('DELETE FROM internacoes WHERE id_internacao = ANY($1)', [idsAntigas]);
  for (const t of ['movimentacoes', 'contato_pele_pele', 'indicadores_leito']) await apagar(t, 'id_internacao = ANY($1)', idsCenso);

  // 2. pacientes (reaproveita o cadastro se já existir com mesmo nome e nascimento)
  const cad = await q(`SELECT id_paciente, upper(trim(nome)) AS nome, to_char(data_nascimento,'YYYY-MM-DD') AS nasc FROM pacientes`);
  const porChave = new Map(cad.map(p => [p.nome + '|' + p.nasc, p.id_paciente])), ids = new Set(cad.map(p => p.id_paciente));
  const troca = new Map();
  for (const p of D.pacientes) {
    const outro = !ids.has(p.id_paciente) && porChave.get(p.nome.toUpperCase() + '|' + p.data_nascimento);
    if (outro) troca.set(p.id_paciente, outro);
  }
  const pid = id => troca.get(id) || id;
  await gravar('pacientes', D.pacientes.filter(p => !troca.has(p.id_paciente)), 'id_paciente');

  // 3. leitos (casados por setor e número)
  const atuais = await q('SELECT * FROM leitos WHERE setor_nome = ANY($1)', [nomes]);
  backup.leitos = atuais;
  const lid = new Map(), usados = new Set();
  let criados = 0;
  const leitos = D.leitos.map(l => {
    const a = atuais.find(x => x.setor_nome === setor(l.setor_nome) && !usados.has(x.id_leito) && numero(x.numero_leito) === numero(l.numero_leito));
    if (a) usados.add(a.id_leito); else criados++;
    lid.set(l.id_leito, a ? a.id_leito : l.id_leito);
    return { ...l, id_leito: lid.get(l.id_leito), setor_nome: setor(l.setor_nome), id_paciente_atual: l.id_paciente_atual && pid(l.id_paciente_atual), id_paciente_mae: null, id_paciente_rn: null };
  });
  await gravar('leitos', leitos, 'id_leito');
  const sobra = atuais.filter(a => !usados.has(a.id_leito)).map(a => a.id_leito);
  if (sobra.length) await q('DELETE FROM leitos WHERE id_leito = ANY($1)', [sobra]); // leitos a mais distorcem a taxa

  // 4. internações, movimentações e indicadores
  const ajusta = r => ({ ...r, setor_nome: setor(r.setor_nome), id_paciente: pid(r.id_paciente), id_leito: lid.get(r.id_leito) || r.id_leito });
  const obs = new Map(antigas.filter(a => a.status === 'Ativo' && a.observacao_procedimento).map(a => [norm(a.nome_paciente), a.observacao_procedimento]));
  const nomePac = new Map(D.pacientes.map(p => [p.id_paciente, p.nome]));
  await gravar('internacoes', D.internacoes.map(i => ({ ...ajusta(i),
    observacao_procedimento: i.observacao_procedimento || (i.status === 'Ativo' && obs.get(norm(nomePac.get(i.id_paciente)))) || '' })), 'id_internacao');
  await gravar('movimentacoes', D.movimentacoes, 'id_movimentacao');
  await gravar('contato_pele_pele', D.contato_pele_pele.map(ajusta));
  await gravar('indicadores_leito', D.indicadores_leito.map(ajusta));

  console.log(`\nInternações antigas removidas: ${nRemovidas} | leitos criados: ${criados} | leitos excedentes removidos: ${sobra.length}`);
  console.table(await q(`SELECT l.setor_nome AS setor, COUNT(*)::int AS leitos, COUNT(*) FILTER (WHERE status='Ocupado')::int AS ocupados,
    ROUND(100.0*COUNT(*) FILTER (WHERE status='Ocupado')/COUNT(*),1)::text || '%' AS taxa,
    (SELECT COUNT(*)::int FROM internacoes i WHERE i.setor_nome=l.setor_nome) AS internacoes,
    (SELECT COUNT(*)::int FROM internacoes i JOIN movimentacoes m USING (id_internacao) WHERE i.setor_nome=l.setor_nome) AS saidas
    FROM leitos l WHERE l.setor_nome = ANY($1) GROUP BY l.setor_nome ORDER BY 1`, [nomes]));

  const limite = D.movimentacoes.map(m => m.data_hora_saida).sort().pop().slice(0, 10);
  const fora = D.movimentacoes.filter(m => m.tipo_movimento === 'Transferencia' && /^(ALCON|ABRIGO|CUIDADOS|UEN)/.test(m.destino.toUpperCase()));
  const porInt = new Map(D.internacoes.map(i => [i.id_internacao, i]));
  console.log('Saídas para setores fora desta importação, nos últimos 3 dias (conferir no destino):');
  console.table(fora.filter(m => (new Date(limite) - new Date(m.data_hora_saida.slice(0, 10))) <= 2 * 864e5)
    .map(m => ({ paciente: nomePac.get(porInt.get(m.id_internacao).id_paciente), de: porInt.get(m.id_internacao).setor_nome, para: m.destino, quando: m.data_hora_saida })));
  const dup = await q(`SELECT p.nome, string_agg(i.setor_nome, ' e ') AS setores FROM internacoes i JOIN pacientes p USING (id_paciente)
    WHERE i.status='Ativo' GROUP BY upper(p.nome), p.nome, p.data_nascimento HAVING COUNT(*) > 1`);
  if (dup.length) { console.log('Pacientes ativos em dois leitos (conferir):'); console.table(dup); }

  if (!GRAVAR) throw SIMULACAO;
  const arq = path.join(__dirname, 'backup-censo-' + Date.now() + '.json');
  fs.writeFileSync(arq, JSON.stringify(backup, null, 1));
  console.log('Cópia dos registros removidos ou alterados: ' + arq);
}

transacao(importar)
  .then(() => { console.log('Dados GRAVADOS.'); process.exit(0); })
  .catch(e => {
    if (e === SIMULACAO) { console.log('SIMULAÇÃO: nada foi gravado. Para gravar, repita com --gravar.'); process.exit(0); }
    console.error('Nada foi gravado. Erro:', e.message); process.exit(1);
  });
