(() => {
  const el = id => document.getElementById(id);
  const rpc = (action, params) => new Promise((ok, fail) => google.script.run.withSuccessHandler(ok).withFailureHandler(fail).consultarRadar(action,params));
  const fields = {
    acompanhamento:[['codigos','Códigos SIGTAP acompanhados (separados por espaço)']],
    catalogo:[['q','Código ou descrição'],['type','Tabela',['sigtap','cid','cbo']]],
    comparar:[['from','Competência anterior',[]],['search','Filtrar procedimento']],
    validar:[['procedimento','Código SIGTAP'],['cid','CID-10'],['cbo','CBO'],['idade','Idade em anos'],['sexo','Sexo',['','F','M']],['quantidade','Quantidade'],['secundario','Procedimento secundário'],['cpfInformado','CPF informado?',['Não','Sim']],['cnsInformado','CNS informado?',['Não','Sim']],['laudoAnexado','Laudo anexado?',['Não','Sim']],['autorizacaoInformada','Autorização informada?',['Não','Sim']]],
    municipios:[['q','Nome ou código IBGE'],['uf','UF']],
    simular:[['producao','Procedimentos e quantidades mensais (um por linha)'],['multiplicadorTabela','Multiplicador da tabela'],['municipioIbge','Código IBGE (6 dígitos)']]
  };
  let competencias=[], generation=0;
  function draw(){
    generation++;
    el('resultado').replaceChildren(); el('campos').replaceChildren();
    for(const [key,label,opts] of fields[el('acao').value]){
      const wrapper=document.createElement('label'); wrapper.className='col-md-4';wrapper.textContent=label;
      const input=document.createElement(opts?'select':key==='producao'?'textarea':'input'); input.name=key;input.className=opts?'form-select':'form-control';
      if(opts) for(const value of (key==='from'?competencias.slice(1):opts)) input.add(new Option(value.label ?? value,value.code ?? value));
      if(['quantidade','idade','multiplicadorTabela'].includes(key)){input.type='number';input.min=key==='idade'?0:1;input.step=key==='multiplicadorTabela'?'0.1':'1';}
      if(key==='quantidade'||key==='multiplicadorTabela')input.value=1;
      if(['procedimento','codigo','quantidade'].includes(key))input.required=true;
      if(key==='producao'){input.rows=3;input.placeholder='Código SIGTAP, quantidade mensal';input.required=true;}
      if(key==='codigos')input.value=localStorage.getItem('natus-radar-codigos')||'';
      wrapper.append(input);el('campos').append(wrapper);
    }
  }
  function rows(title,list,cols){
    const h=document.createElement('h3');h.className='h6';h.textContent=title;el('resultado').append(h);
    if(!list.length){el('resultado').append('Nenhum registro.');return;}
    const wrap=document.createElement('div');wrap.className='table-responsive';
    const t=document.createElement('table');t.className='table table-sm';wrap.append(t);
    const header=t.createTHead().insertRow();for(const [,label] of cols){const th=document.createElement('th');th.textContent=label;header.append(th);}
    const body=t.createTBody();
    for(const item of list){const tr=body.insertRow();for(const [key] of cols){
      const v=item[key];tr.insertCell().textContent=v==null?'—':key.endsWith('Cents')?(v/100).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):Array.isArray(v)?v.join(', '):v;
    }}
    el('resultado').append(wrap);
  }
  const codes=[['codigo','Código'],['descricao','Descrição']];
  el('acao').onchange=draw;
  el('consulta').onsubmit=async e=>{
    e.preventDefault();const n=++generation;const action=el('acao').value;
    const p=Object.fromEntries(new FormData(e.target));p.competencia=el('competencia').value;
    if(action==='validar')for(const k of ['cpfInformado','cnsInformado','laudoAnexado','autorizacaoInformada'])p[k]=p[k]==='Sim';
    if(action==='comparar'){p.to=p.competencia;if(!p.from||p.from>=p.to){el('resultado').textContent='Selecione duas competências em ordem cronológica.';return;}}
    if(action==='simular'){
      const linhas=p.producao.trim().split(/\r?\n/).map(l=>l.trim().match(/^(\d{10})[\s,;]+([1-9]\d{0,5})$/));
      if(linhas.length>50 || linhas.some(l=>!l)){el('resultado').textContent='Informe até 50 linhas com código de 10 dígitos e quantidade mensal positiva.';return;}
      p.items=linhas.map(l=>({codigo:l[1],quantidadeMensal:Number(l[2])}));
      delete p.producao;
    }
    el('resultado').textContent='Consultando…';
    try{const d=await rpc(action,p);if(n!==generation)return;el('resultado').replaceChildren();
      if(action==='acompanhamento'){localStorage.setItem('natus-radar-codigos',p.codigos);rows('Procedimentos acompanhados neste navegador',d,[...codes,['situacao','Situação'],['anteriorCents','Anterior'],['atualCents','Atual']]);}
      if(action==='catalogo')rows('Resultados',d.procedures.concat(d.cids,d.cbos),p.type==='sigtap'?[...codes,['valorAmbCents','Ambulatorial'],['valorHospCents','Hospitalar']]:codes);
      if(action==='validar')rows(d.verdict.replaceAll('_',' '),d.checks,[['title','Verificação'],['message','Resultado'],['suggestion','Observação']]);
      if(action==='municipios')rows('Municípios encontrados: '+d.total,d.items,[['codigoIbge','IBGE'],['nome','Município'],['uf','UF'],['tetoPabCents','Teto PAB']]);
      if(action==='comparar')for(const [label,list,extra] of [['Novos',d.novos,[]],['Revogados',d.revogados,[]],['Aumentos',d.reajustes.altas,[['oldCents','Anterior'],['newCents','Atual']]],['Reduções',d.reajustes.quedas,[['oldCents','Anterior'],['newCents','Atual']]],['Alterações de regra',d.mudancasRegras,[['changes','Mudanças']]]])rows(label,list,[...codes,...extra]);
      if(action==='simular'){rows('Projeção', [d.totals],[['totalUnidadesMes','Produção mensal'],['monthlySus1xCents','Tabela SUS'],['monthlyCustomCents','Mensal simulado'],['annualCustomCents','Anual simulado']]);if(d.alerts.length)rows('Observações',d.alerts,[['message','Alerta']]);const imprimir=document.createElement('button');imprimir.type='button';imprimir.className='btn btn-light btn-sm d-print-none';imprimir.textContent='Imprimir projeção';imprimir.onclick=()=>window.print();el('resultado').append(imprimir);}
    }catch(err){if(n===generation)el('resultado').textContent=err.message;}
  };
  const syncButton=el('sincronizar');
  async function andamento(action){
    syncButton.disabled=true;
    try{
      const s=await rpc(action,{});
      el('andamento').textContent=s.mensagem;
      if(s.executando){setTimeout(()=>andamento('andamento'),3500);return;}
      if(syncButton.dataset.iniciado){delete syncButton.dataset.iniciado;atualizarStatus();}
    }catch(e){el('andamento').textContent=e.message;}
    syncButton.disabled=false;
  }
  if(syncButton.parentElement.dataset.admin==='1'){
    syncButton.hidden=false;syncButton.onclick=()=>{syncButton.dataset.iniciado='1';andamento('sincronizar');};
    andamento('andamento');
  }
  function atualizarStatus(){rpc('status',{}).then(s=>{
    el('competencia').replaceChildren();
    competencias=s.competencias;for(const c of competencias)el('competencia').add(new Option(c.label,c.code));
    el('estado').textContent=s.indexed?'Última competência importada: '+s.latestCompetenciaLabel:'Base SUS vazia. Importe uma competência BDSIA no servidor do Radar.';
    draw();
  }).catch(e=>el('estado').textContent=e.message);}
  draw();atualizarStatus();
})();
