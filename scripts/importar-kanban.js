/* Importa a ocupação da planilha Kanban (scripts/kanban-dados.json) para o banco do Natus.
 *   node scripts/importar-kanban.js                   simulação: mostra o resultado e desfaz tudo
 *   node scripts/importar-kanban.js --gravar          grava
 *   ... --substituir                     a planilha prevalece: remove internações ativas que não estão nela
 *   ... --criar-setores                               cria os setores que não existirem
 */
require('../lib/env');
const crypto = require('crypto');
const { transacao } = require('../lib/db');
// UTIN e UCIN vêm do Censo 2.0 (importar-censo.js); a planilha Kanban não mexe neles
const dados = require('./kanban-dados.json').filter(d => !/^(UTIN|UCIN)/i.test(d.setor));
const GRAVAR = process.argv.includes('--gravar');
const CRIAR_SETORES = process.argv.includes('--criar-setores');
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f.\s]/g, '').toUpperCase();
const id = p => p + '-IMP-' + crypto.randomUUID();
// use se os leitos do ALCON 2 no sistema começam em 01 (na planilha começam em 46)
const SUBSTITUIR = process.argv.includes('--substituir');
// setores que têm aba na planilha (CCO, UEN e Acolher não são tocados)
const ESCOPO = ['ADMISSÃO', 'PPP', 'CPNI', 'UGAR', 'ALCON 1', 'ALCON 2', 'SRPA', 'UTI MATERNA'];
const nome = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim().replace(/^RN DE /, '');
const numLeito = v => Number((String(v).match(/(\d+)\s*$/) || [])[1]);
const ALCON2_DO_1 = process.argv.includes('--alcon2-do-1');
const SIMULACAO = new Error('simulacao');

async function substituir(c, q) {
  const backup = { leitos: [], internacoes: [], dependentes: {} };
  const mantidos = new Set(); // linhas da planilha que já estão no Natus
  let removidas = 0;
  for (const setorPlan of ESCOPO) {
    const linhas = dados.filter(d => norm(d.setor) === norm(setorPlan) && !d.duplicadoDe);
    const leitos = (await q('SELECT * FROM leitos')).filter(l => norm(l.setor_nome) === norm(setorPlan));
    const ativas = (await q(`SELECT i.*, p.nome AS nome_paciente FROM internacoes i JOIN pacientes p USING (id_paciente) WHERE i.status='Ativo'`))
      .filter(i => norm(i.setor_nome) === norm(setorPlan));
    backup.leitos.push(...leitos);
    const manter = new Set();
    for (const d of linhas) {
      const leito = leitos.find(l => numLeito(l.numero_leito) === d.leito);
      const i = leito && ativas.find(a => a.id_leito === leito.id_leito && nome(a.nome_paciente) === nome(d.nome));
      if (!i) {
        // linha sem data: não dá para importar, então o leito não é esvaziado
        if (leito && !d.entrada) ativas.filter(a => a.id_leito === leito.id_leito).forEach(a => manter.add(a.id_internacao));
        continue;
      }
      manter.add(i.id_internacao); mantidos.add(d);
      if (leito.id_paciente_rn) ativas.filter(a => a.id_paciente === leito.id_paciente_rn).forEach(a => manter.add(a.id_internacao));
      backup.internacoes.push(i);
      if (d.entrada) await q('UPDATE internacoes SET data_hora_entrada=$2 WHERE id_internacao=$1', [i.id_internacao, d.entrada]);
      await q('UPDATE pacientes SET nome=$2, data_nascimento=COALESCE($3::date, data_nascimento), numero_prontuario=COALESCE(NULLIF($4, \'\'), numero_prontuario) WHERE id_paciente=$1',
        [i.id_paciente, d.nome, d.nascimento, d.prontuario]);
    }
    const sair = ativas.filter(a => !manter.has(a.id_internacao));
    for (const i of sair) {
      backup.internacoes.push(i);
      const id_ = i.id_internacao;
      const apagar = async (tabela, onde) => {
        if (!(await q('SELECT to_regclass($1) AS t', [tabela]))[0].t) return;
        const r = await q(`DELETE FROM ${tabela} WHERE ${onde} RETURNING *`, [id_]);
        if (r.length) (backup.dependentes[tabela] = backup.dependentes[tabela] || []).push(...r);
      };
      await apagar('nascimentos', 'id_parto IN (SELECT id_parto FROM partos WHERE id_internacao_mae=$1)');
      await apagar('partos', 'id_internacao_mae=$1');
      await apagar('altas_binomio', 'id_internacao_mae=$1 OR id_internacao_rn=$1');
      for (const t of ['exames_internacao', 'ficha_alertas', 'movimentacoes', 'contato_pele_pele', 'indicadores_leito',
        'regulacao_cards', 'evolucoes_soap', 'prescricoes', 'trocas_leito']) await apagar(t, 'id_internacao=$1');
      await apagar('internacoes', 'id_internacao=$1');
      removidas++;
    }
    const ficam = ativas.filter(a => manter.has(a.id_internacao));
    for (const l of leitos) {
      if (ficam.some(a => a.id_leito === l.id_leito)) continue;
      if (l.status === 'Ocupado' || l.id_paciente_atual) await q(`UPDATE leitos SET status='Livre', id_paciente_atual=NULL, id_paciente_mae=NULL, id_paciente_rn=NULL WHERE id_leito=$1`, [l.id_leito]);
    }
  }
  console.log('Substituição: ' + mantidos.size + ' iguais mantidos | ' + removidas + ' internações antigas removidas');
  return { backup, mantidos };
}

async function importar(c) {
  const q = async (sql, v) => (await c.query(sql, v)).rows;
  const setores = new Map((await q('SELECT nome_setor FROM setores')).map(r => [norm(r.nome_setor), r.nome_setor]));
  const rel = [];
  const antes = SUBSTITUIR ? new Map((await q('SELECT setor_nome, COUNT(*)::int AS n FROM leitos GROUP BY setor_nome')).map(r => [norm(r.setor_nome), r.n])) : new Map();
  if (ALCON2_DO_1) dados.forEach(d => { if (d.setor === 'ALCON 2' && d.leito != null) d.leito -= 45; });
  const troca = SUBSTITUIR ? await substituir(c, q) : null;
  for (const d of dados) {
    const anota = resultado => rel.push({ aba: d.aba, linha: d.linha, leito: d.leito, nome: d.nome.slice(0, 32), resultado, avisos: d.avisos.join('; ') });
    if (troca && troca.mantidos.has(d)) { anota('OK (já estava igual)'); continue; }
    if (d.duplicadoDe) { anota('PULADO: repetido em ' + d.duplicadoDe); continue; }
    if (!d.entrada) { anota('PULADO: sem data de admissão'); continue; }
    if (d.leito == null && d.setor !== 'UEN') { anota('PULADO: sem número de leito'); continue; }
    let setor = setores.get(norm(d.setor));
    if (!setor) {
      if (!CRIAR_SETORES || d.setor.startsWith('ALCON')) { anota('PULADO: setor ' + d.setor + ' não cadastrado'); continue; }
      setor = d.setor;
      await q('INSERT INTO setores (id_setor, nome_setor) VALUES ($1,$2)', [id('SETOR'), setor]);
      setores.set(norm(setor), setor);
    }
    // paciente já cadastrado (mesmo prontuário e nome, ou mesmo nome e nascimento)
    let pac = (await q(`SELECT id_paciente FROM pacientes WHERE upper(trim(nome))=upper($1)
      AND (($2<>'' AND numero_prontuario=$2) OR data_nascimento=$3::date) LIMIT 1`, [d.nome, d.prontuario, d.nascimento]))[0];
    if (pac && (await q(`SELECT 1 FROM internacoes WHERE id_paciente=$1 AND status='Ativo' LIMIT 1`, [pac.id_paciente])).length) { anota('PULADO: já está internado'); continue; }

    const leitos = await q('SELECT id_leito, numero_leito, status, id_paciente_atual FROM leitos WHERE upper(setor_nome)=upper($1)', [setor]);
    let leito = d.leito == null ? null : leitos.find(l => Number((String(l.numero_leito).match(/(\d+)\s*$/) || [])[1]) === d.leito);
    let criado = false;
    if (leito && (leito.status === 'Ocupado' || leito.id_paciente_atual)) { anota('PULADO: ' + leito.numero_leito + ' já ocupado'); continue; }
    // ALCON 1 e 2 já existem no sistema: não cria leito novo, apenas avisa
    if (!leito && d.setor.startsWith('ALCON')) { anota('PULADO: leito ' + d.leito + ' não existe em ' + setor); continue; }
    if (!leito) {
      const n = String(d.leito || leitos.length + 1).padStart(2, '0');
      leito = { id_leito: id('LEITO'), numero_leito: (setor === 'UEN' ? 'LT Extra-' : 'Leito ') + n };
      await q(`INSERT INTO leitos (id_leito, setor_nome, numero_leito, status) VALUES ($1,$2,$3,'Livre')`, [leito.id_leito, setor, leito.numero_leito]);
      criado = true;
    }
    if (!pac) {
      pac = { id_paciente: id('PAC') };
      await q('INSERT INTO pacientes (id_paciente, nome, data_nascimento, sexo, numero_prontuario, nome_mae) VALUES ($1,$2,$3,$4,$5,$6)',
        [pac.id_paciente, d.nome, d.nascimento, d.sexo, d.prontuario, d.nomeMae]);
    }
    await q(`INSERT INTO internacoes (id_internacao, id_paciente, id_leito, numero_leito, setor_nome, data_hora_entrada, status, tipo_paciente, hora_nascimento, observacao_procedimento)
      VALUES ($1,$2,$3,$4,$5,$6,'Ativo',$7,$8,$9)`,
      [id('INT'), pac.id_paciente, leito.id_leito, leito.numero_leito, setor, d.entrada, d.tipo, d.horaNascimento, d.observacao]);
    const alcon = setor.toUpperCase().startsWith('ALCON');
    await q(`UPDATE leitos SET status='Ocupado', id_paciente_atual=$2, id_paciente_mae=$3 WHERE id_leito=$1`, [leito.id_leito, pac.id_paciente, alcon ? pac.id_paciente : null]);
    anota(criado ? 'OK (leito criado)' : 'OK');
  }
  console.table(rel);
  if (SUBSTITUIR) {
    // trava: muitos leitos inexistentes indica numeração diferente entre planilha e sistema
    for (const s of ESCOPO) {
      const falta = rel.filter((r, i) => norm(dados[i].setor) === norm(s) && /leito criado|não existe/.test(r.resultado)).length;
      if (antes.get(norm(s)) && falta > 3) {
        const msg = s + ': ' + falta + ' leitos da planilha não existem no sistema. Confira a numeração antes de substituir.';
        if (GRAVAR) throw new Error(msg);
        console.log('ATENÇÃO - ' + msg);
      }
    }
    if (GRAVAR) {
      const arq = require('path').join(__dirname, 'backup-substituicao-' + Date.now() + '.json');
      require('fs').writeFileSync(arq, JSON.stringify(troca.backup, null, 1));
      console.log('Cópia dos registros alterados: ' + arq);
    }
  }
  for (const r of await q(`SELECT setor_nome, string_agg(numero_leito, ', ' ORDER BY numero_leito) AS leitos FROM leitos WHERE upper(setor_nome) LIKE 'ALCON%' GROUP BY setor_nome ORDER BY 1`)) console.log('Leitos cadastrados em ' + r.setor_nome + ': ' + r.leitos);
  for (const s of ['ALCON 1', 'ALCON 2']) console.log(s + ': ' + dados.filter((d, i) => d.setor === s && rel[i].resultado.startsWith('OK')).length + ' importados');
  console.log('Importados:', rel.filter(r => r.resultado.startsWith('OK')).length, '| Pulados:', rel.filter(r => r.resultado.startsWith('PULADO')).length);
  if (!GRAVAR) throw SIMULACAO;
}

transacao(importar)
  .then(() => { console.log('Dados GRAVADOS.'); process.exit(0); })
  .catch(e => {
    if (e === SIMULACAO) { console.log('SIMULAÇÃO: nada foi gravado. Para gravar, repita com --gravar.'); process.exit(0); }
    console.error('Nada foi gravado. Erro:', e.message); process.exit(1);
  });
