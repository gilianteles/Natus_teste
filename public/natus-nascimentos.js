/* Nascimentos: vínculo persistente por paciente, sem criar internação implícita. */
(function(){
'use strict';
const el=id=>document.getElementById(id), esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rotuloLeito=v=>{const s=String(v??'').trim();return s?(/^leito\b/i.test(s)?s:'Leito '+s):'';};
const rotuloSetor=v=>(window.NatusEscape&&NatusEscape.rotuloSetor)?NatusEscape.rotuloSetor(v):(String(v??'').trim().toUpperCase()==='UEN'?'Leito Extra CCO Neonatal':String(v??''));
const rpc=(fn,...a)=>new Promise((resolve,reject)=>google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[fn](...a));
const MESES_CURTOS=['JAN','FEV','MAR','ABR','MAI','JUN','JUL','AGO','SET','OUT','NOV','DEZ'];
const setor=()=>typeof setorAtualParam!=='undefined'?setorAtualParam:(typeof setorAtual!=='undefined'?setorAtual:(el('filtroSetor')?.value||'TODOS'));
const obst=()=>['PPP','CCO','CPNI'].includes(setor());
let fields,dialog,request=0;
const schema=()=>fields?Promise.resolve(fields):fetch('/nascimentos-campos.json').then(r=>r.json()).then(x=>fields=x);
const box=(title,content)=>`<section class="card p-3 mb-3"><h4>${esc(title)}</h4>${content}</section>`;
const values=(fs,data)=>`<dl class="row">${fs.map(f=>`<dt class="col-md-5">${esc(f.label)}</dt><dd class="col-md-7">${esc(data?.[f.key]??'Não informado')}</dd>`).join('')}</dl>`;
function modal(title,html){
 const div=document.createElement('div');div.className='modal fade';div.tabIndex=-1;
 div.innerHTML=`<div class="modal-dialog modal-fullscreen"><div class="modal-content"><div class="modal-header"><h3>${esc(title)}</h3><button class="btn-close" data-bs-dismiss="modal" aria-label="Fechar"></button></div><div class="modal-body">${html}</div></div></div>`;
 document.body.append(div);const m=new bootstrap.Modal(div);m.show();div.addEventListener('hidden.bs.modal',()=>{m.dispose();div.remove();});return div;
}
function input(f){
 const attrs=`name="${f.scope}_${f.key}" ${f.required?'required':''}`;
 const field=f.type==='select'?`<select class="form-select" ${attrs}><option value="">Não informado</option>${f.options.map(v=>`<option>${esc(v)}</option>`).join('')}</select>`:`<input class="form-control" type="${f.type}" ${attrs} ${f.min!=null?`min="${f.min}" max="${f.max}" step="${['AC','AD','AE','AF'].includes(f.key)?'0.1':'1'}"`:''} maxlength="500">`;
 return `<label class="col-md-4 mb-3">${esc(f.label)} ${f.required?'*':''}${field}</label>`;
}
async function registrar(idInternacaoMae){
 try{
 const fs=await schema();
 const offEl=el('offcanvasPaciente'),off=offEl?bootstrap.Modal.getInstance(offEl):null;
 if(off&&offEl.classList.contains('show'))await new Promise(resolve=>{offEl.addEventListener('hidden.bs.modal',resolve,{once:true});off.hide();});
 const moms=(typeof globalInternadosAtivos!=='undefined'?globalInternadosAtivos:[]).filter(x=>x.tipoPaciente!=='RN');
 const maesSelecionada=idInternacaoMae!=null?String(idInternacaoMae):'';
 dialog=modal('Registro de nascimento',`<form id="nascForm" novalidate>
 <nav class="nasc-steps" aria-label="Etapas do registro de nascimento">
   <div class="nasc-step active" data-step="1"><span>1</span>Mãe e parto</div>
   <div class="nasc-step" data-step="2"><span>2</span>Dados do RN</div>
 </nav>
 <section data-nasc-step="1">
   <p class="text-muted small">O RN fica vinculado à mãe. A internação, quando necessária, é registrada separadamente.</p>
   <div class="row">
     <label class="col-md-6 mb-3">Mãe *<select name="idInternacao" id="nascMae" class="form-select" required><option value="">Selecione</option>${moms.map(m=>`<option value="${esc(m.idInternacao)}" ${String(m.idInternacao)===maesSelecionada?'selected':''}>${esc(m.nome)}${m.numeroLeito?` — ${esc(rotuloLeito(m.numeroLeito))}`:''}</option>`).join('')}</select></label>
     <label class="col-md-3 mb-3">Tipo de parto *<select name="tipoParto" class="form-select" required>${(setor()==='CCO'?['Cesárea']:['Normal','Cesárea']).map(x=>`<option>${x}</option>`).join('')}</select></label>
   </div>
   <h4>Dados da mãe e do parto</h4>
   <div class="row">${fs.filter(f=>f.scope==='parto').map(input).join('')}</div>
   <p id="nascStatus1" class="small text-danger fw-semibold" role="alert"></p>
   <div class="d-flex justify-content-end"><button type="button" class="btn btn-primary fw-semibold" id="nascProximo">Continuar <i class="bi bi-arrow-right ms-1"></i></button></div>
 </section>
 <section data-nasc-step="2" hidden>
   <p class="text-muted small">Dados maternos e assistenciais são registrados uma vez por parto; os próximos RNs reutilizam esses dados. Em gestação múltipla, repita o registro com outra ordem de RN.</p>
   <div class="row">
     <label class="col-md-3 mb-3">Ordem do RN *<input name="ordem" class="form-control" type="number" min="1" max="10" value="1" required></label>
     <label class="col-md-9 mb-3">Nome do RN (opcional)<input name="nomeRn" class="form-control" maxlength="200"></label>
   </div>
   <h4>Dados deste RN</h4>
   <div class="row">${fs.filter(f=>f.scope==='rn').map(input).join('')}</div>
   <p role="status" id="nascStatus" class="small fw-semibold"></p>
   <div class="d-flex justify-content-between gap-2">
     <button type="button" class="btn btn-light fw-semibold" id="nascVoltar"><i class="bi bi-arrow-left me-1"></i>Voltar</button>
     <button class="btn btn-primary fw-semibold" type="submit">Salvar nascimento</button>
   </div>
 </section></form>`);
 const form=dialog.querySelector('form');
 const step1=form.querySelector('[data-nasc-step="1"]'),step2=form.querySelector('[data-nasc-step="2"]');
 const mostrarPasso=n=>{
   step1.hidden=n!==1;step2.hidden=n!==2;
   dialog.querySelectorAll('.nasc-step').forEach(s=>{const ativo=Number(s.getAttribute('data-step'))===n;s.classList.toggle('active',ativo);if(ativo)s.setAttribute('aria-current','step');else s.removeAttribute('aria-current');});
   const alvo=n===1?form.querySelector('#nascMae'):form.querySelector('[name=ordem]');
   if(alvo&&n===2)alvo.focus();
 };
 const validarSecao=secao=>{
   let primeiro=null;
   Array.from(secao.querySelectorAll('input,select,textarea')).forEach(c=>{const ok=c.checkValidity();c.classList.toggle('is-invalid',!ok);if(!ok&&!primeiro)primeiro=c;});
   if(primeiro){primeiro.focus();return false;}return true;
 };
 form.addEventListener('input',e=>{if(e.target.classList)e.target.classList.remove('is-invalid');});
 form.addEventListener('change',e=>{if(e.target.classList)e.target.classList.remove('is-invalid');});
 form.querySelector('#nascProximo').addEventListener('click',()=>{
   const st1=form.querySelector('#nascStatus1');
   if(!validarSecao(step1)){st1.textContent='Preencha os campos obrigatórios da mãe e do parto.';return;}
   st1.textContent='';mostrarPasso(2);
 });
 form.querySelector('#nascVoltar').addEventListener('click',()=>{
   el('nascStatus').textContent='';mostrarPasso(1);
 });
 form.addEventListener('submit',async e=>{
   e.preventDefault();
   const st=el('nascStatus');
   if(!validarSecao(step1)){st.textContent='';mostrarPasso(1);const st1=form.querySelector('#nascStatus1');st1.textContent='Preencha os campos obrigatórios da mãe e do parto.';return;}
   if(!validarSecao(step2)){st.className='small text-danger fw-semibold';st.textContent='Preencha os campos obrigatórios do RN.';return;}
   const submit=form.querySelector('[type=submit]');submit.disabled=true;
   const raw=Object.fromEntries(new FormData(form)),d={idInternacao:raw.idInternacao,tipoParto:raw.tipoParto,ordem:Number(raw.ordem),nomeRn:raw.nomeRn,parto:{},rn:{}};
   fs.forEach(f=>d[f.scope][f.key]=raw[f.scope+'_'+f.key]);
   try{await rpc('registrarNascimento',d);st.className='small text-success fw-semibold';st.textContent='Nascimento salvo. Consulte a ficha da mãe; o RN ainda não está internado.';submit.textContent='Salvo';if(typeof carregarDashboard==='function')carregarDashboard();}
   catch(err){st.className='small text-danger fw-semibold';st.textContent=err.message;submit.disabled=false;}
 });
 }catch(e){alert(e.message);}
}
async function detalhes(leito,body){
 const section=document.createElement('section');body.append(section);section.textContent='Carregando dados completos da mãe e do RN…';
 try{
 const fs=await schema();const id=leito.idInternacao;
 const pep=await rpc('obterProntuario',id);
 if(!section.isConnected)return;
 const renderObject=(obj)=>`<dl class="row">${Object.entries(obj||{}).filter(([k,v])=>v!=null&&typeof v!=='object'&&!/^id/i.test(k)).map(([k,v])=>`<dt class="col-md-4">${esc(k)}</dt><dd class="col-md-8">${esc(rotuloSetor(v))}</dd>`).join('')}</dl>`;
 section.innerHTML=box('Cadastro e internação',renderObject(pep.internacao));
 for(const b of pep.binomio||[])section.insertAdjacentHTML('beforeend',box(`${b.tipoPaciente}: ${b.nome}`,renderObject(b)));
 if(leito.tipoPaciente==='RN'||pep.internacao.sexo!=='F')return;
 const nascs=await rpc('obterNascimentos',{idInternacao:id});
 if(!section.isConnected)return;
 if(!nascs.length){section.insertAdjacentHTML('beforeend','<p>Nenhum registro de nascimento vinculado.</p>');return;}
 const vistos=new Set();
 for(const n of nascs){
 if(!vistos.has(n.id_parto)){vistos.add(n.id_parto);section.insertAdjacentHTML('beforeend',box(`Parto — ${n.tipo_parto} / ${rotuloSetor(n.setor_origem)}`,values(fs.filter(f=>f.scope==='parto'),n.dados_parto)));}
 const card=document.createElement('section');card.className='card p-3 mb-3';
 card.innerHTML=`<h4>${esc(n.nome)} — RN ${esc(n.ordem)}</h4><p>${n.internacao?`Internação: ${esc(n.internacao.status)} / ${esc(rotuloSetor(n.internacao.setor))}`:'Apenas vinculado à mãe — sem internação'}</p>${values(fs.filter(f=>f.scope==='rn'),n.dados)}`;
 if(n.condicao==='Nascido Vivo'&&n.internacao?.status!=='Ativo'){
 const btn=document.createElement('button');btn.className='btn btn-outline-primary';btn.textContent='Internar este RN';btn.onclick=()=>admitir(n);card.append(btn);}
 section.append(card);
 }
 }catch(e){section.textContent=e.message;}
}
async function admitir(n){
 try{
 bootstrap.Modal.getInstance(el('offcanvasPaciente'))?.hide();
 const beds=await rpc('getLeitosDisponiveisSetor',setor(),'RN');
 const div=modal('Internação do RN vinculado',`<form><p>${esc(n.nome)} — ${esc(rotuloSetor(setor()))}</p><label>Leito<select class="form-select" name="leitoId" required><option value="">Selecione</option>${beds.map(l=>`<option value="${esc(l.ID_Leito)}">${esc(l.Numero_Leito)}</option>`).join('')}</select></label><label>Data<input class="form-control" name="data" type="date" required></label><label>Hora<input class="form-control" name="hora" type="time" required></label><p role="status"></p><button type="submit" class="btn btn-primary mt-3">Confirmar internação</button></form>`);
 div.querySelector('form').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('button');b.disabled=true;try{await rpc('registrarInternacao',{...Object.fromEntries(new FormData(e.target)),idNascimento:n.id_nascimento,setor:setor(),procedencia:'NASCIDO NA MATERNIDADE'});location.reload();}catch(err){e.target.querySelector('[role=status]').textContent=err.message;b.disabled=false;}};
 }catch(e){alert(e.message);}
}
function altaOption(){
 const wrap=el('altaBinWrap');if(!wrap)return;
 const ativo=typeof globalInternadosAtivos!=='undefined'?globalInternadosAtivos.find(i=>i.idInternacao===el('movPaciente').value):null;
 wrap.hidden=!(setor().startsWith('ALCON')&&el('movTipo').value==='Alta'&&['MAE','MÃE'].includes(ativo?.tipoPaciente));el('movAltaBinomio').checked=false;
}
async function refresh(){
 const id=++request;const s=setor();const isPanel=!!el('grid-leitos');
 if(el('btnNasc'))el('btnNasc').hidden=!obst();
 if(isPanel){
 for(const l of typeof globalDataLeitos!=='undefined'?globalDataLeitos:[]){
 if(l.nascimentosVinculados){const cards=document.querySelectorAll('[onclick^="abrirOffcanvasDetalhes"]');for(const card of cards){if(card.getAttribute('onclick').includes(l.ID_Leito)&&!card.querySelector('.nascIcon')){const badge=document.createElement('span');badge.className='nascIcon badge bg-info';badge.title='RN vinculado ao cadastro da mãe';badge.textContent='👶';card.append(badge);}}}
 }
 }
 const area=el('nascDashboard');if(!area)return;
 const alcon=s.startsWith('ALCON'),eligible=obst()||s==='TODOS'||s.startsWith('Todos');area.hidden=!(alcon||eligible);if(area.hidden)return;
 const now=new Date();const ano=Number(el('filtroAno')?.value)||now.getFullYear(),mes=Number(el('filtroMes')?.value)||now.getMonth()+1;
 try{
 if(alcon){const inicio=isPanel?new Intl.DateTimeFormat('en-CA',{timeZone:'America/Manaus'}).format(now):`${ano}-${String(mes).padStart(2,'0')}-01`;const fim=isPanel?inicio:`${ano}-${String(mes).padStart(2,'0')}-${new Date(ano,mes,0).getDate()}`;const r=await rpc('obterAltasBinomio',{setor:s,inicio,fim});if(id===request)area.innerHTML=box(`Altas de binômio ${isPanel?'hoje':'no mês'}`,`<strong class="fs-2">${r.total}</strong><p>Alta conjunta ou mãe com RN apenas vinculado.</p>`);return;}
 if(isPanel){area.hidden=true;return;}
 const d=await rpc('obterDashboardNascimentos',{setor:s.startsWith('Todos')?'TODOS':s,ano,mes});if(id!==request)return;
 const labels={internacoes:'Internações maternas',partos:'Partos',partosEnfermeiro:'Partos por Enfermeiro(a)s',nascimentos:'Nascimentos',vivos:'Nascidos vivos',mortos:'Nascidos mortos'};
 area.innerHTML='<h3>Partos e nascimentos</h3><p>Por data do nascimento e setor de origem. Gemelares: um parto, dois nascimentos. Internações maternas usam a data de admissão.</p><div class="row g-3 nasc-kpis">'+Object.entries(d.kpis).map(([k,v])=>`<div class="col-6 col-md-4 col-xl">${box(labels[k],`<strong class="fs-2">${v}</strong>${k==='nascimentos'?`<div class="nasc-sexos" aria-label="Nascimentos por sexo"><span class="nasc-sexo nasc-sexo-m" title="Masculino"><i class="bi bi-gender-male" aria-hidden="true"></i><b>${(d.sexos&&d.sexos.masculinos)||0}</b><small>Masculino</small></span><span class="nasc-sexo nasc-sexo-f" title="Feminino"><i class="bi bi-gender-female" aria-hidden="true"></i><b>${(d.sexos&&d.sexos.femininos)||0}</b><small>Feminino</small></span></div>`:''}`)}</div>`).join('')+'</div><button id="exportNasc" class="btn btn-outline-primary mb-3">Exportar indicadores CSV</button><div id="nascCharts" class="row"></div><h4>Relatório diário</h4><div class="table-responsive"><table class="table"><thead><tr><th>Dia</th><th>Internações maternas</th><th>Partos</th><th>Nascimentos</th><th>Vivos</th><th>Mortos</th></tr></thead><tbody>'+d.diarios.map(r=>`<tr><td>${r.dia}</td><td>${r.internacoes}</td><td>${r.partos}</td><td>${r.nascimentos}</td><td>${r.vivos}</td><td>${r.mortos}</td></tr>`).join('')+'</tbody></table></div>';
 const chart=(label,counts,total)=>{const host=document.createElement('div');host.className='col-lg-6';host.innerHTML=box(label,Object.entries(counts).map(([k,v])=>`<div class="mb-2">${esc(rotuloSetor(k))}: <b>${v}</b> (${total?(100*v/total).toFixed(1):0}%)<div class="progress" role="img" aria-label="${esc(rotuloSetor(k))}: ${v}"><div class="progress-bar" style="width:${total?100*v/total:0}%"></div></div></div>`).join(''));el('nascCharts').append(host);};
 chart('Partos por mês (ano selecionado)',Object.fromEntries(d.mensais.map(r=>[r.mes,r.partos])),d.mensais.reduce((s,r)=>s+r.partos,0));
 Object.values(d.groups).forEach(g=>chart(g.label,g.counts,g.total));
 const report=document.createElement('div');
 report.innerHTML='<h4>Relatórios da planilha PPP</h4><p>Expanda um indicador para conferir os totais diários, o comparativo mensal e o percentual anual. Campos vazios aparecem como não informados.</p>'+Object.values(d.groups).map(g=>`<details class="card p-3 mb-2"><summary>${esc(rotuloSetor(g.label))}</summary><h5 class="mt-3">Diário — mês selecionado</h5><div class="table-responsive"><table class="table table-sm"><thead><tr><th>Categoria</th>${d.diarios.map(r=>`<th>${r.dia}</th>`).join('')}<th>Total</th></tr></thead><tbody>${g.series.map(r=>`<tr><th>${esc(rotuloSetor(r.category))}</th>${r.dias.map(v=>`<td>${v}</td>`).join('')}<td>${r.dias.reduce((a,b)=>a+b,0)}</td></tr>`).join('')}</tbody></table></div><h5>Comparativo mensal / anual</h5><div class="table-responsive"><table class="table table-sm"><thead><tr><th>Categoria</th>${d.mensais.map(r=>`<th>${r.mes}</th>`).join('')}<th>Total</th><th>% anual</th></tr></thead><tbody>${g.series.map(r=>`<tr><th>${esc(rotuloSetor(r.category))}</th>${r.meses.map(v=>`<td>${v}</td>`).join('')}<td>${g.annualCounts[r.category]}</td><td>${g.annualTotal?(100*g.annualCounts[r.category]/g.annualTotal).toFixed(1):0}%</td></tr>`).join('')}</tbody></table></div></details>`).join('');area.append(report);
 report.querySelectorAll('details').forEach((detail,index)=>{
  const g=Object.values(d.groups)[index],select=document.createElement('select'),plot=document.createElement('div');select.className='form-select my-2';select.setAttribute('aria-label','Categoria do gráfico mensal');select.innerHTML=g.series.map((r,j)=>`<option value="${j}">${esc(rotuloSetor(r.category))}</option>`).join('');
  const draw=()=>{const r=g.series[Number(select.value)];if(!r)return;const max=Math.max(1,...r.meses);plot.innerHTML='<h5>Gráfico mensal da categoria</h5>'+r.meses.map((v,j)=>`<div class="d-flex gap-2 align-items-center"><span style="width:2rem">${j+1}</span><div class="progress flex-grow-1"><div class="progress-bar" style="width:${100*v/max}%"></div></div><b style="width:3rem">${v}</b></div>`).join('');};select.onchange=draw;detail.append(select,plot);draw();
 });


 if(['PPP','CCO'].includes(s)){
   el('loadingDashboard')?.before(area);
   area.querySelector('h3').textContent='Produção obstétrica · '+s+' · '+String(mes).padStart(2,'0')+'/'+ano;
   const graficos=el('nascCharts'), diario=graficos.nextElementSibling, tabela=diario.nextElementSibling;
   const relMensal=document.createElement('section');relMensal.className='card p-3 mb-3';
   relMensal.innerHTML='<h4>Relatório mensal completo · modelo ENTRADA</h4>'+
     '<p class="small text-muted">Gera uma planilha XLSX com uma linha por RN (gemelares repetem os dados maternos) e salva um retrato do mês para reimpressão e auditoria.</p>'+
     '<button id="btnGerarRelMensal" class="btn btn-natus fw-semibold"><i class="bi bi-file-earmark-excel me-1"></i>Gerar, salvar e baixar relatório mensal</button>'+
     '<div id="relMensalStatus" class="small mt-2" role="status" aria-live="polite"></div><div id="relMensalLista"></div>';
   report.after(relMensal);
   const menu=document.createElement('nav');menu.className='ficha-nav';menu.ariaLabel='Visualização do relatório';graficos.before(menu);
   const blocos=[[graficos],[diario,tabela],[report],[relMensal]], nomes=['Gráficos do mês','Relatório diário','Comparativo anual','Relatório mensal'];
   const botoes=nomes.map((nome,k)=>{const b=document.createElement('button');b.textContent=nome;b.onclick=()=>abrir(k);menu.append(b);return b;});
   function abrir(k){blocos.forEach((items,j)=>{items.forEach(item=>item.hidden=j!==k);botoes[j].setAttribute('aria-pressed',String(k===j));});}
   const filtro=document.createElement('select');filtro.className='form-select mb-3';filtro.ariaLabel='Indicador do gráfico';
   const cards=Array.from(graficos.children);
   ['Produção mensal',...Object.values(d.groups).map(g=>g.label)].forEach((nome,j)=>filtro.add(new Option(nome,j)));
   filtro.onchange=()=>cards.forEach((c,j)=>{c.hidden=j!==Number(filtro.value);c.className='col-12';});
   graficos.prepend(filtro);filtro.onchange();report.querySelector('h4').textContent='Comparativo por indicador · '+s;abrir(0);
    const atalho=document.createElement('button');atalho.id='btnRelMensalAtalho';atalho.className='btn btn-natus mb-3 ms-2';atalho.innerHTML='<i class="bi bi-file-earmark-excel me-1"></i>Relatório mensal (XLSX)';
    atalho.onclick=()=>{abrir(3);relMensal.scrollIntoView({behavior:'smooth',block:'center'});relMensal.querySelector('#btnGerarRelMensal').click();};
    el('exportNasc').after(atalho);
   const st=relMensal.querySelector('#relMensalStatus'),listaHost=relMensal.querySelector('#relMensalLista');
   const baixarBase64=(nome,base64,mime)=>{const bin=atob(base64);const bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);const url=URL.createObjectURL(new Blob([bytes],{type:mime||'application/octet-stream'}));const a=document.createElement('a');a.href=url;a.download=nome;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);};
   const carregarLista=async()=>{const lista=await rpc('listarRelatoriosMensaisPPP',{setor:s,ano});if(!lista.length){listaHost.innerHTML='<p class="small text-muted mt-3">Nenhum relatório salvo para '+esc(s)+' em '+ano+'.</p>';return;}listaHost.innerHTML='<h5 class="mt-3">Relatórios salvos em '+ano+'</h5><div class="list-group">'+lista.map(r=>{const tot=(r.resumo&&r.resumo.total)||0;return '<div class="list-group-item d-flex justify-content-between align-items-center gap-2"><div><b>'+esc(MESES_CURTOS[(r.mes||1)-1])+' / '+esc(r.ano)+'</b><div class="small text-muted">'+tot+' nascimento(s) · '+esc(r.arquivoNome)+'</div></div><button class="btn btn-sm btn-outline-primary" data-rel="'+esc(r.id)+'"><i class="bi bi-download me-1"></i>Baixar XLSX</button></div>';}).join('')+'</div>';listaHost.querySelectorAll('[data-rel]').forEach(b=>b.onclick=async()=>{try{const r=await rpc('baixarRelatorioMensalPPP',{id:b.getAttribute('data-rel')});baixarBase64(r.arquivoNome,r.base64,r.mime);}catch(e){st.textContent=e.message;}});};
   relMensal.querySelector('#btnGerarRelMensal').onclick=async function(){const b=this;b.disabled=true;st.textContent='Gerando relatório...';try{const r=await rpc('gerarRelatorioMensalPPP',{setor:s,ano,mes});const arq=await rpc('baixarRelatorioMensalPPP',{id:r.id});baixarBase64(arq.arquivoNome,arq.base64,arq.mime);st.textContent='Relatório salvo e baixado: '+r.arquivoNome+' ('+r.resumo.total+' nascimento(s)).';await carregarLista();}catch(e){st.textContent=e.message;}finally{b.disabled=false;}};
   carregarLista().catch(e=>{listaHost.textContent=e.message;});
 }
 el('exportNasc').onclick=()=>{const rows=[['Indicador','Categoria','Quantidade','Denominador']];Object.values(d.groups).forEach(g=>Object.entries(g.counts).forEach(([k,v])=>rows.push([g.label,rotuloSetor(k),v,g.total])));Object.values(d.groups).forEach(g=>g.series.forEach(r=>{r.dias.forEach((v,j)=>rows.push([g.label+' diário',rotuloSetor(r.category)+' / dia '+(j+1),v,'']));r.meses.forEach((v,j)=>rows.push([g.label+' mensal',rotuloSetor(r.category)+' / mês '+(j+1),v,'']));}));d.diarios.forEach(r=>rows.push(['Diário',r.dia,r.nascimentos,'']));d.mensais.forEach(r=>rows.push(['Partos mensal',r.mes,r.partos,'']));const csv='\ufeff'+rows.map(r=>r.map(v=>'"'+String(v).replace(/^[=+@-]/,"'").replace(/"/g,'""')+'"').join(';')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download=`nascimentos_${ano}_${mes}.csv`;a.click();URL.revokeObjectURL(url);};
 }catch(e){if(id===request)area.textContent=e.message;}
}
function init(){
 if(el('grid-leitos')){
 const b=document.createElement('button');b.id='btnNasc';b.className='btn btn-primary';b.textContent='Registrar nascimento';b.onclick=registrar;document.querySelector('.nt-actions')?.prepend(b);
 const wrap=document.createElement('label');wrap.id='altaBinWrap';wrap.hidden=true;wrap.className='form-check my-3';wrap.innerHTML='<input id="movAltaBinomio" type="checkbox" class="form-check-input"> Alta conjunta de mãe e RN internado (desmarcado: somente a mãe)';el('formMovimentacao')?.querySelector('.modal-body')?.append(wrap);
 ['movPaciente','movTipo'].forEach(id=>el(id)?.addEventListener('change',altaOption));el('modalMovimentacao')?.addEventListener('show.bs.modal',altaOption);
 }
 const area=document.createElement('section');area.id='nascDashboard';area.className='my-3';const parent=document.querySelector('.content-wrap, body > .container-fluid');if(el('grid-leitos'))parent?.prepend(area);else parent?.append(area);
 ['seletorSetor','headerSetor','filtroSetor','filtroAno','filtroMes'].forEach(id=>el(id)?.addEventListener('change',()=>setTimeout(refresh,0)));
 refresh();
}
window.NatusNascimentos={registrar,detalhes,refresh};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);else init();
})();
