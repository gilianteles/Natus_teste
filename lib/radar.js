const actions = Object.freeze({
  sincronizar: 'syncDatasusPackage', andamento: 'syncDatasusPackage',
  acompanhamento: 'computeCompetenciaDiff', status: 'getSusStatus', catalogo: 'searchSusCatalog', comparar: 'computeCompetenciaDiff',
  validar: 'validateAntiGlosa', municipios: 'listMunicipios', simular: 'simulateMunicipalityContract'
});
async function consultarRadar(ctx, action, params = {}) {
  if (!Object.hasOwn(actions, action)) throw new Error('Consulta desconhecida.');
  if (action === 'sincronizar') require('./auth').exigirAdministrador(ctx);
  if (action !== 'catalogo') require('./auth').exigirAdministrativo(ctx);
  if (process.env.NATUS_RADAR_URL) {
    const response = await fetch(process.env.NATUS_RADAR_URL, {method:'POST', redirect:'error',
      headers:{'Content-Type':'application/json', Authorization:'Bearer ' + process.env.NATUS_RADAR_KEY},
      body: JSON.stringify({action, params}), signal:AbortSignal.timeout(20000)});
    if (!response.ok) throw new Error('Serviço do Radar SUS indisponível.');
    const data = await response.json();
    if (data.error) throw new Error(data.error);
    return data.result;
  }
  return local(action, params);
}
let sync = {executando:false,mensagem:''};
async function local(action, params) {
  if (!Object.hasOwn(actions, action)) throw new Error('Consulta desconhecida.');
  if (action === 'andamento') return sync;
  if (action === 'sincronizar') {
    if (sync.executando) return sync;
    if (process.env.VERCEL) throw new Error('Configure o serviço persistente do Radar para sincronizar.');
    sync = {executando:true,mensagem:'Importando competência…'};
    const worker = require('node:child_process').spawn(process.execPath,[require('node:path').join(__dirname,'../scripts/radar-sync.mjs')],{stdio:'inherit'});
    worker.once('error',()=>{sync={executando:false,mensagem:'Falha ao iniciar o importador.'};});
    worker.once('exit',code=>{sync={executando:false,mensagem:code===0?'Sincronização concluída.':'Falha na importação. Confira o log do servidor do Radar.'};});
    return sync;
  }
  const engine = await import('./datasus.mjs');
  const db = engine.openSusDatabase();
  if (action === 'acompanhamento') {
    const competencias = engine.getAvailableCompetencias(db);
    const atual = params.competencia || competencias[0];
    if (!atual || !competencias.includes(atual)) throw new Error('Competência indisponível.');
    const anterior = competencias[competencias.indexOf(atual)+1];
    const codigos = Array.from(new Set(String(params.codigos || '').split(/[\s,;]+/).filter(Boolean)));
    if (!codigos.length || codigos.length > 30 || codigos.some(c => !/^\d{10}$/.test(c))) throw new Error('Informe até 30 códigos SIGTAP de 10 dígitos.');
    const obter = db.prepare('SELECT * FROM sus_procedimentos WHERE competencia=? AND codigo=?');
    return codigos.map(codigo => {
      const novo = obter.get(atual,codigo), antigo = anterior && obter.get(anterior,codigo);
      const valor = p => p ? p.valor_amb_cents || p.valor_total_cents : null;
      let situacao = novo ? 'Vigente' : 'Ausente nesta competência';
      if (anterior && novo && !antigo) situacao = 'Novo na competência';
      if (antigo && !novo) situacao = 'Saiu da tabela';
      if (antigo && novo && valor(novo) !== valor(antigo)) situacao = valor(novo)>valor(antigo)?'Valor subiu':'Valor caiu';
      return {codigo,descricao:(novo || antigo)?.descricao || '',situacao,anteriorCents:valor(antigo),atualCents:valor(novo)};
    });
  }
  if (action === 'status') {
    try { engine.completarServicosSus({ log: {} }); } catch { /* base sem pacote local: segue */ }
    return engine.getSusStatus(db);
  }
  return engine[actions[action]](db, params);
}
module.exports = {consultarRadar, local};
