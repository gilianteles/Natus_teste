const {query,transacao}=require('./db');
const A=require('./auth'), U=require('./util'), B=require('./binomio');
const {registrarLog}=require('./log');
const campos=require('../public/nascimentos-campos.json');
const S=v=>String(v??'').trim();
async function mae(ctx,id,c={query}) {
 const i=(await c.query(`SELECT i.*,p.nome,p.sexo FROM internacoes i JOIN pacientes p USING(id_paciente) WHERE id_internacao=$1`,[S(id)])).rows[0];
 if(!i)throw new Error('Internação não encontrada.');
 A.exigirSetor(ctx,i.setor_nome);
 if(B.tipoInternacao(i)==='RN'||i.sexo!=='F')throw new Error('Selecione a internação da mãe.');
 return i;
}
function validar(d,scope) {
 const out={};
 for(const f of campos.filter(f=>f.scope===scope)) {
  const v=S(d?.[f.key]);
  if(!v){if(f.required)throw new Error(`Informe ${f.label}.`);continue;}
  if(v.length>500)throw new Error(`Texto muito longo: ${f.label}.`);
  if(f.type==='select'&&!f.options.includes(v))throw new Error(`Opção inválida: ${f.label}.`);
  if(f.type==='number'&&(!Number.isFinite(Number(v))||Number(v)<f.min||Number(v)>f.max))throw new Error(`Valor inválido: ${f.label}.`);
  if(f.type==='date'&&(!/^\d{4}-\d{2}-\d{2}$/.test(v)||new Date(v+'T12:00:00Z').toISOString().slice(0,10)!==v))throw new Error('Data inválida.');
  if(f.type==='time'&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(v))throw new Error('Hora inválida.');
  out[f.key]=f.type==='number'?Number(v):v;
 }
 return out;
}
async function registrarNascimento(ctx,d) {
 return transacao(async c=>{
  const i=await mae(ctx,d.idInternacao,c);
  if(i.status!=='Ativo'||!['PPP','CCO','CPNI'].includes(i.setor_nome))throw new Error('O nascimento deve ser registrado em internação materna ativa no PPP, CCO ou CPNI.');
  const pd=validar(d.parto,'parto'),rn=validar(d.rn,'rn');
  const ordem=Number(d.ordem);
  if(!Number.isInteger(ordem)||ordem<1||ordem>10)throw new Error('Ordem do RN inválida.');
  const dt=new Date(U.montarDataHora(rn.AS,rn.W));
  if(dt>new Date())throw new Error('Nascimento não pode ser no futuro.');
  if(dt<new Date(i.data_hora_entrada)&&pd.O!=='SIM')throw new Error('Nascimento anterior à admissão: informe parto domiciliar quando aplicável.');
  let parto=(await c.query('SELECT * FROM partos WHERE id_internacao_mae=$1',[i.id_internacao])).rows[0];
  if(!parto){
   // Não cria outro parto ao registrar o segundo RN depois de uma transferência.
   parto=(await c.query(`SELECT p.* FROM partos p JOIN internacoes x ON x.id_internacao=p.id_internacao_mae WHERE p.id_mae=$1 AND x.data_hora_entrada<=$2 AND EXISTS(SELECT 1 FROM nascimentos n WHERE n.id_parto=p.id_parto AND abs(n.data_nascimento-$3::date)<=1)`,[i.id_paciente,i.data_hora_entrada,rn.AS])).rows[0];
  }
  if(!parto){
   const tipo=i.setor_nome==='CCO'?'Cesárea':S(d.tipoParto)||'Normal';
   if(!['Normal','Cesárea'].includes(tipo))throw new Error('Tipo de parto inválido.');
   parto=(await c.query(`INSERT INTO partos(id_parto,id_mae,id_internacao_mae,setor_origem,tipo_parto,dados,criado_por) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,[U.novoId('PARTO'),i.id_paciente,i.id_internacao,i.setor_nome,tipo,JSON.stringify(pd),ctx.sessao.nome])).rows[0];
  }
  const existe=(await c.query('SELECT * FROM nascimentos WHERE id_parto=$1 AND ordem=$2',[parto.id_parto,ordem])).rows[0];
  if(existe)throw new Error('Esta ordem de RN já foi registrada neste parto. Consulte os registros antes de repetir.');
  const id=U.novoId('NASC'),pac=U.novoId('PAC');
  await c.query(`INSERT INTO pacientes(id_paciente,nome,data_nascimento,sexo,nome_mae) VALUES($1,$2,$3,$4,$5)`,[pac,S(d.nomeRn)||`RN ${ordem} de ${i.nome}`,rn.AS,rn.AA==='INDEF.'?'I':rn.AA,i.nome]);
  await c.query(`INSERT INTO nascimentos(id_nascimento,id_parto,ordem,id_rn,data_nascimento,hora_nascimento,condicao,dados) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,[id,parto.id_parto,ordem,pac,rn.AS,rn.W,rn.X,JSON.stringify(rn)]);
  await c.query("UPDATE internacoes SET tipo_paciente='MAE' WHERE id_internacao=$1",[i.id_internacao]);
  await registrarLog(c,ctx.sessao.nome,'REGISTRAR_NASCIMENTO',`Nascimento ${id}; parto ${parto.id_parto}; mãe ${i.id_paciente}. Sem internação automática.`);
  return {success:true,idNascimento:id,idPaciente:pac,idParto:parto.id_parto};
 });
}
async function obterNascimentos(ctx,d) {
 const i=await mae(ctx,d.idInternacao);
 return (await query(`SELECT n.*,p.dados AS dados_parto,p.tipo_parto,p.setor_origem,r.nome,
 (SELECT jsonb_build_object('id',x.id_internacao,'setor',x.setor_nome,'status',x.status) FROM internacoes x WHERE x.id_paciente=n.id_rn ORDER BY x.data_hora_entrada DESC LIMIT 1) AS internacao
 FROM partos p JOIN nascimentos n USING(id_parto) JOIN pacientes r ON r.id_paciente=n.id_rn
 WHERE p.id_mae=$1 ORDER BY n.data_nascimento,n.ordem`,[i.id_paciente])).rows;
}
async function registrarAltaBinomio(c,i,dt,rn=null){
 await c.query(`INSERT INTO altas_binomio(id_internacao_mae,id_internacao_rn,setor_nome,data_hora,modalidade) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,[i.id_internacao,rn,i.setor_nome,dt,rn?'CONJUNTA':'VINCULADO']);
}
async function registrarAltaVinculado(c,i,dt){
 const r=await c.query(`SELECT 1 FROM partos p JOIN nascimentos n USING(id_parto) WHERE p.id_mae=$1 AND n.condicao='Nascido Vivo' AND n.data_nascimento<=$2::date AND n.data_nascimento>= $3::date - 30 AND NOT EXISTS(SELECT 1 FROM internacoes x WHERE x.id_paciente=n.id_rn) LIMIT 1`,[i.id_paciente,dt,i.data_hora_entrada]);
 if(r.rows.length)await registrarAltaBinomio(c,i,dt);
}
async function obterAltasBinomio(ctx,d){
 A.exigirSetor(ctx,d.setor);
 return (await query(`SELECT count(*)::int total FROM altas_binomio WHERE setor_nome=$1 AND data_hora::date BETWEEN $2::date AND $3::date`,[d.setor,d.inicio,d.fim])).rows[0];
}
module.exports={registrarNascimento,obterNascimentos,registrarAltaBinomio,registrarAltaVinculado,obterAltasBinomio,validar};
function agregar(rows,ano,mes,admissoes=[]) {
 const all=rows.filter(r=>String(r.data_nascimento).slice(0,4)===String(ano));
 const data=all.filter(r=>!mes||Number(String(r.data_nascimento).slice(5,7))===Number(mes));
 const unique=rs=>Array.from(new Map(rs.map(r=>[r.id_parto,r])).values());
 const partoDate=r=>String(r.data_parto||r.data_nascimento);
 const partosAno=unique(all).filter(r=>partoDate(r).slice(0,4)===String(ano));
 const partos=partosAno.filter(r=>!mes||Number(partoDate(r).slice(5,7))===Number(mes)), groups={};
 const group=(key,label,rs,fn)=>{
  const counts={},annual=rs===data?all:partosAno,annualCounts={};
  for(const r of rs){const v=S(fn(r))||'Não informado';counts[v]=(counts[v]||0)+1;}
  for(const r of annual){const v=S(fn(r))||'Não informado';annualCounts[v]=(annualCounts[v]||0)+1;}
  const date=r=>rs===data?String(r.data_nascimento):partoDate(r);
  const series=Object.keys(annualCounts).map(category=>({category,
   dias:Array.from({length:new Date(ano,mes,0).getDate()},(_,j)=>rs.filter(r=>(S(fn(r))||'Não informado')===category&&Number(date(r).slice(8,10))===j+1).length),
   meses:Array.from({length:12},(_,j)=>annual.filter(r=>(S(fn(r))||'Não informado')===category&&Number(date(r).slice(5,7))===j+1).length)
  }));
  groups[key]={label,total:rs.length,counts,annualCounts,annualTotal:annual.length,series};
 };
 group('tipo','Tipo de parto',partos,r=>r.tipo_parto);group('condicao','Condição ao nascer',data,r=>r.condicao);
 for(const f of campos.filter(f=>f.type==='select'||['Y','Z'].includes(f.key)))group(f.key,f.label,f.scope==='rn'?data:partos,r=>(f.scope==='rn'?r.dados:r.dados_parto)?.[f.key]);
 group('idade','Idade materna',partos,r=>{const a=r.dados_parto.F;return a==null?'Não informado':a<18?'≤17 anos':a<=25?'18–25 anos':a<=40?'26–40 anos':'>40 anos';});
 group('peso','Peso ao nascer',data,r=>r.dados.AB==null?'Não informado':r.dados.AB<2500?'<2500 g':'≥2500 g');
 group('turno','Turno de nascimento (07h–18h59 / 19h–06h59)',data,r=>{const h=Number(String(r.hora_nascimento).slice(0,2));return h>=7&&h<19?'Diurno':'Noturno';});
 const serie=(rs)=>{const sexo=r=>S((r.dados&&r.dados.AA)||r.sexo_rn||'').toUpperCase().charAt(0);return {partos:unique(rs).length,nascimentos:rs.length,vivos:rs.filter(r=>r.condicao==='Nascido Vivo').length,mortos:rs.filter(r=>r.condicao==='Nascido Morto').length,masculinos:rs.filter(r=>sexo(r)==='M').length,femininos:rs.filter(r=>sexo(r)==='F').length};};
 const mensais=Array.from({length:12},(_,n)=>({mes:n+1,internacoes:admissoes.filter(r=>Number(String(r.data).slice(5,7))===n+1).length,...serie(all.filter(r=>Number(String(r.data_nascimento).slice(5,7))===n+1)),partos:partosAno.filter(r=>Number(partoDate(r).slice(5,7))===n+1).length}));
 const dias=mes?new Date(ano,mes,0).getDate():31;
 const diarios=Array.from({length:dias},(_,n)=>({dia:n+1,internacoes:admissoes.filter(r=>Number(String(r.data).slice(5,7))===Number(mes)&&Number(String(r.data).slice(8,10))===n+1).length,...serie(data.filter(r=>Number(String(r.data_nascimento).slice(8,10))===n+1)),partos:partos.filter(r=>Number(partoDate(r).slice(8,10))===n+1).length}));
 const s=serie(data);
 const partosEnfermeiro=partos.filter(r=>/ENFERMEIR/i.test(S((r.dados_parto||{}).AT))).length;
 return {kpis:{partos:partos.length,partosEnfermeiro,nascimentos:s.nascimentos,vivos:s.vivos,mortos:s.mortos,internacoes:admissoes.filter(r=>!mes||Number(String(r.data).slice(5,7))===Number(mes)).length},sexos:{masculinos:s.masculinos,femininos:s.femininos},groups,mensais,diarios};
}
async function obterDashboardNascimentos(ctx,d){
 const setor=S(d.setor);if(!setor||setor==='TODOS')A.exigirAdministrativo(ctx);else A.exigirSetor(ctx,setor);
 const ano=Number(d.ano),mes=Number(d.mes);if(!Number.isInteger(ano)||ano<2000||ano>2100||!Number.isInteger(mes)||mes<1||mes>12)throw new Error('Período inválido.');
 const filtro=(!setor||setor==='TODOS')?null:setor;
 const rows=(await query(`SELECT (SELECT min(nn.data_nascimento)::text FROM nascimentos nn WHERE nn.id_parto=n.id_parto) data_parto,n.id_parto,n.data_nascimento::text,n.hora_nascimento::text,n.condicao,n.dados,r.sexo sexo_rn,p.dados dados_parto,p.tipo_parto FROM nascimentos n JOIN partos p USING(id_parto) JOIN pacientes r ON r.id_paciente=n.id_rn WHERE n.data_nascimento >= $1::date AND n.data_nascimento < $2::date AND ($3::text IS NULL OR p.setor_origem=$3)`,[`${ano}-01-01`,`${ano+1}-01-01`,filtro])).rows;
 const ads=(await query(`SELECT data_hora_entrada::date::text data FROM internacoes WHERE setor_nome IN ('PPP','CCO','CPNI') AND ($3::text IS NULL OR setor_nome=$3) AND data_hora_entrada >= $1::date AND data_hora_entrada < $2::date AND upper(tipo_paciente) NOT IN ('RN')`,[`${ano}-01-01`,`${ano+1}-01-01`,filtro])).rows;
 return agregar(rows,ano,mes,ads);
}
module.exports.obterDashboardNascimentos=obterDashboardNascimentos;
module.exports.agregar=agregar;

/* ================= Relatório mensal completo (modelo ENTRADA PPP/CENSO) ================= */
/* Cabeçalho da aba ENTRADA da planilha PPP_CENSO_2026 (52 colunas, na ordem original). */
const CABECALHO_ENTRADA = [
  'Nº','CLASSIFICAÇÃO DE ROBSON','PROFISSIONAL','DATA DA INTERNAÇÃO','NOME','IDADE','Nº GESTAÇÕES',
  'PARTO NORMAL','PARTO CESÁREA','ABORTO','CONSULTA DE PRÉ-NATAL','IDADE GESTACIONAL',
  'FEZ USO DO PARTOGRAMA?','ACOMPANHANTE. QUEM?','PARTO DOMICILIAR?','DIETA','VENÓCLISE','BOAS PRATICAS',
  'AMNIOTOMIA','OCITOCINA NO 1º ESTÁGIO','OCITOCINA NO 2º ESTÁGIO','HPP','HORA DO NASCIMENTO RN',
  'Nascido Vivo ou Nascido Morto','APGAR NO 1º MIN','APGAR NO 5º MIN','SEXO','PESO','ESTATURA','PC','PT','PAB',
  'CONTATO PELE A PELE IMEDIATO','CLAMP. OPORTUNO DO CORDÃO','DEQUITAÇÃO COMPLETA DA PLACENTA','APÓS MINUTOS',
  'EXTRAÇÃO MANUAL DA PLACENTA','OCITOCINA 3º ESTÁGIO','AMAMENTAÇÃO NA 1º HORA','POSIÇÃO SELECIONADA',
  'LACERAÇÃO','TEVE HPP?','EPISIOTOMIA','REANIMAÇÃO NEONATAL','DATA DO NASCIMENTO RN','QUEM ASSISTIU AO PARTO?',
  'PUERPERA PRECISOU SER ENCAMINHADA PARA OUTRO SETOR','BINÔMIO ENCAMINHADO AO ALCON?','TRANSFERIDO EXTERNO',
  'LEITO DE Nº','DATA DE ENCAMINHAMENTO','MÊS'
];
/* Mapeamento cabeçalho -> chave de dados (B..AY) e escopo. */
const MAPA_ENTRADA = {
  'CLASSIFICAÇÃO DE ROBSON':['parto','B'],'PROFISSIONAL':['parto','C'],'IDADE':['parto','F'],
  'Nº GESTAÇÕES':['parto','G'],'PARTO NORMAL':['parto','H'],'PARTO CESÁREA':['parto','I'],'ABORTO':['parto','J'],
  'CONSULTA DE PRÉ-NATAL':['parto','K'],'IDADE GESTACIONAL':['parto','L'],'FEZ USO DO PARTOGRAMA?':['parto','M'],
  'ACOMPANHANTE. QUEM?':['parto','N'],'PARTO DOMICILIAR?':['parto','O'],'DIETA':['parto','P'],'VENÓCLISE':['parto','Q'],
  'BOAS PRATICAS':['parto','R'],'AMNIOTOMIA':['parto','S'],'OCITOCINA NO 1º ESTÁGIO':['parto','T'],
  'OCITOCINA NO 2º ESTÁGIO':['parto','U'],'HPP':['parto','V'],'HORA DO NASCIMENTO RN':['rn','W'],
  'Nascido Vivo ou Nascido Morto':['rn','X'],'APGAR NO 1º MIN':['rn','Y'],'APGAR NO 5º MIN':['rn','Z'],
  'SEXO':['rn','AA'],'PESO':['rn','AB'],'ESTATURA':['rn','AC'],'PC':['rn','AD'],'PT':['rn','AE'],'PAB':['rn','AF'],
  'CONTATO PELE A PELE IMEDIATO':['rn','AG'],'CLAMP. OPORTUNO DO CORDÃO':['rn','AH'],
  'DEQUITAÇÃO COMPLETA DA PLACENTA':['parto','AI'],'APÓS MINUTOS':['parto','AJ'],'EXTRAÇÃO MANUAL DA PLACENTA':['parto','AK'],
  'OCITOCINA 3º ESTÁGIO':['parto','AL'],'AMAMENTAÇÃO NA 1º HORA':['rn','AM'],'POSIÇÃO SELECIONADA':['parto','AN'],
  'LACERAÇÃO':['parto','AO'],'TEVE HPP?':['parto','AP'],'EPISIOTOMIA':['parto','AQ'],'REANIMAÇÃO NEONATAL':['rn','AR'],
  'QUEM ASSISTIU AO PARTO?':['parto','AT'],'PUERPERA PRECISOU SER ENCAMINHADA PARA OUTRO SETOR':['parto','AU'],
  'BINÔMIO ENCAMINHADO AO ALCON?':['parto','AV'],'TRANSFERIDO EXTERNO':['parto','AW'],'LEITO DE Nº':['parto','AX'],
  'DATA DE ENCAMINHAMENTO':['parto','AY']
};
const NUMERICOS_ENTRADA = new Set(['IDADE','Nº GESTAÇÕES','PARTO NORMAL','PARTO CESÁREA','ABORTO',
  'APGAR NO 1º MIN','APGAR NO 5º MIN','PESO','ESTATURA','PC','PT','PAB']);
const DATAS_ENTRADA = new Set(['DATA DA INTERNAÇÃO','DATA DO NASCIMENTO RN','DATA DE ENCAMINHAMENTO']);
const MESES_CURTOS = ['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];

function isoData(v) {
  if (v == null || v === '') return '';
  if (v instanceof Date) return `${v.getFullYear()}-${U.pad(v.getMonth() + 1)}-${U.pad(v.getDate())}`;
  const s = String(v);
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : s;
}
function horaCurta(v) {
  const s = S(v);
  return /^\d{1,2}:\d{2}/.test(s) ? s.slice(0, 5) : s;
}
function numeroEntrada(v) {
  let s = String(v == null ? '' : v).trim();
  if (!s) return '';
  if (/[a-zA-Z]/.test(s)) s = s.replace(/[^\d.,\-]/g, '');
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^-?\d{1,3}\.\d{3}$/.test(s)) s = s.replace('.', '');
  const n = Number(s);
  return Number.isFinite(n) ? n : '';
}
function linhaEntrada(r, numero, mes) {
  const linha = {};
  for (const h of CABECALHO_ENTRADA) linha[h] = '';
  const parto = r.dados_parto || {}, rn = r.dados_rn || {};
  for (const h of Object.keys(MAPA_ENTRADA)) {
    const [escopo, chave] = MAPA_ENTRADA[h];
    let v = (escopo === 'rn' ? rn : parto)[chave];
    if (v == null) v = '';
    linha[h] = NUMERICOS_ENTRADA.has(h) ? numeroEntrada(v) : S(v);
  }
  linha['Nº'] = numero;
  linha['NOME'] = S(r.nome_mae);
  linha['DATA DA INTERNAÇÃO'] = isoData(r.data_internacao);
  linha['HORA DO NASCIMENTO RN'] = horaCurta(rn.W || r.hora_nascimento);
  linha['DATA DO NASCIMENTO RN'] = isoData(r.data_nascimento);
  linha['MÊS'] = MESES_CURTOS[mes - 1] || '';
  return linha;
}
async function gerarRelatorioMensalPPP(ctx, d) {
  const setor = S(d && d.setor);
  if (!['PPP', 'CCO'].includes(setor)) throw new Error('Relatório mensal disponível apenas para PPP ou CCO.');
  A.exigirSetor(ctx, setor);
  const ano = Number(d.ano), mes = Number(d.mes);
  if (!Number.isInteger(ano) || ano < 2000 || ano > 2100 || !Number.isInteger(mes) || mes < 1 || mes > 12)
    throw new Error('Período inválido.');
  const inicio = `${ano}-${U.pad(mes)}-01`, fim = mes === 12 ? `${ano + 1}-01-01` : `${ano}-${U.pad(mes + 1)}-01`;
  const rows = (await query(`SELECT n.id_nascimento, n.ordem, n.data_nascimento::text AS data_nascimento,
      n.hora_nascimento::text AS hora_nascimento, n.condicao, n.dados AS dados_rn,
      p.id_parto, p.tipo_parto, p.dados AS dados_parto, m.nome AS nome_mae,
      i.data_hora_entrada::text AS data_internacao
    FROM nascimentos n
    JOIN partos p USING(id_parto)
    JOIN pacientes m ON m.id_paciente=p.id_mae
    LEFT JOIN internacoes i ON i.id_internacao=p.id_internacao_mae
    WHERE p.setor_origem=$1 AND n.data_nascimento >= $2::date AND n.data_nascimento < $3::date
    ORDER BY n.data_nascimento, n.ordem, m.nome`, [setor, inicio, fim])).rows;
  const linhas = rows.map((r, i) => linhaEntrada(r, i + 1, mes));
  const partos = new Set(rows.map(r => r.id_parto)).size;
  const vivos = rows.filter(r => S(r.condicao) === 'Nascido Vivo').length;
  const resumo = { setor, ano, mes, total: rows.length, partos, vivos, mortos: rows.length - vivos,
    geradoEm: U.formatarDataHoraStr(new Date()) };
  const arquivoNome = `RELATORIO_ENTRADA_${setor}_${ano}_${U.pad(mes)}.xlsx`;
  const aoa = [CABECALHO_ENTRADA, ...linhas.map(l => CABECALHO_ENTRADA.map(h => l[h] == null ? '' : l[h]))];
  const dados = JSON.stringify(aoa);
  const id = await transacao(async c => {
    const existente = (await c.query(`SELECT id FROM relatorios_mensais WHERE setor=$1 AND ano=$2 AND mes=$3 AND tipo='PPP_CCO'`,
      [setor, ano, mes])).rows[0];
    if (existente) {
      await c.query(`UPDATE relatorios_mensais SET arquivo_nome=$2, dados=$3::jsonb, resumo=$4::jsonb,
          atualizado_em=now() AT TIME ZONE 'America/Manaus' WHERE id=$1`,
        [existente.id, arquivoNome, dados, JSON.stringify(resumo)]);
      return existente.id;
    }
    const novo = U.novoId('REL');
    await c.query(`INSERT INTO relatorios_mensais (id,setor,ano,mes,tipo,arquivo_nome,dados,resumo,criado_por)
      VALUES ($1,$2,$3,$4,'PPP_CCO',$5,$6::jsonb,$7::jsonb,$8)`,
      [novo, setor, ano, mes, arquivoNome, dados, JSON.stringify(resumo), S(ctx.sessao && ctx.sessao.nome) || 'Operador']);
    return novo;
  });
  await registrarLog(null, S(ctx.sessao && ctx.sessao.nome) || 'Operador', 'RELATORIO_MENSAL_GERADO',
    `Relatório ENTRADA ${setor} ${U.pad(mes)}/${ano} gerado e salvo (${rows.length} nascimento(s)).`);
  return { success: true, id, arquivoNome, resumo };
}
async function listarRelatoriosMensaisPPP(ctx, d) {
  d = d || {};
  const setor = S(d.setor) || S(ctx.sessao && ctx.sessao.setor);
  if (!['PPP', 'CCO'].includes(setor)) throw new Error('Informe o setor (PPP ou CCO).');
  A.exigirSetor(ctx, setor);
  const ano = Number(d.ano) || new Date().getFullYear();
  return (await query(`SELECT id, setor, ano, mes, arquivo_nome AS "arquivoNome", resumo,
      criado_por AS "criadoPor", criado_em AS "criadoEm", atualizado_em AS "atualizadoEm"
    FROM relatorios_mensais WHERE setor=$1 AND ano=$2 AND tipo='PPP_CCO' ORDER BY mes`, [setor, ano])).rows;
}
function aoaParaXlsx(aoa) {
  const XLSX = require('xlsx');
  const idxData = CABECALHO_ENTRADA.map((h, i) => DATAS_ENTRADA.has(h) ? i : -1).filter(i => i >= 0);
  const dados = aoa.map((row, ri) => row.map((v, ci) => {
    if (ri > 0 && idxData.includes(ci) && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
      const [y, m, dia] = v.split('-').map(Number);
      return new Date(y, m - 1, dia);
    }
    return v == null ? '' : v;
  }));
  const ws = XLSX.utils.aoa_to_sheet(dados, { cellDates: true, dateNF: 'dd/mm/yyyy' });
  ws['!cols'] = CABECALHO_ENTRADA.map(h => ({ wch: Math.max(10, Math.min(30, h.length + 2)) }));
  ws['!views'] = [{ state: 'frozen', ySplit: 1 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'ENTRADA');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx', cellDates: true });
}
async function baixarRelatorioMensalPPP(ctx, d) {
  const id = S(d && d.id);
  if (!id) throw new Error('Relatório não informado.');
  const r = (await query(`SELECT id, setor, arquivo_nome AS "arquivoNome", dados FROM relatorios_mensais WHERE id=$1 AND tipo='PPP_CCO'`, [id])).rows[0];
  if (!r) throw new Error('Relatório não encontrado. Gere novamente.');
  A.exigirSetor(ctx, r.setor);
  const aoa = Array.isArray(r.dados) ? r.dados : JSON.parse(r.dados || '[]');
  const buffer = aoaParaXlsx(aoa);
  return { success: true, arquivoNome: r.arquivoNome,
    mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', base64: buffer.toString('base64') };
}
module.exports.gerarRelatorioMensalPPP = gerarRelatorioMensalPPP;
module.exports.listarRelatoriosMensaisPPP = listarRelatoriosMensaisPPP;
module.exports.baixarRelatorioMensalPPP = baixarRelatorioMensalPPP;
