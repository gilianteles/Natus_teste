// Testes reais de SQL em PostgreSQL em memória; nenhuma conexão ao banco do hospital.
require('../lib/tz');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');const db=new PGlite(),parsers={};
const q=async(sql,args=[])=>{const ps=args.map(v=>v instanceof Date?`${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,'0')}-${String(v.getDate()).padStart(2,'0')} ${String(v.getHours()).padStart(2,'0')}:${String(v.getMinutes()).padStart(2,'0')}:${String(v.getSeconds()).padStart(2,'0')}`:v);const r=await db.query(sql,ps,{parsers});return {...r,rowCount:r.affectedRows===undefined?r.rows.length:r.affectedRows};};
class Pool{query(...a){return q(...a);}async connect(){return {query:q,release(){}};}on(){}async end(){}}
require.cache[require.resolve('pg')]={loaded:true,exports:{Pool,types:{setTypeParser:(id,fn)=>parsers[id]=fn}}};process.env.DATABASE_URL='isolated-test-only';
const O=require('../lib/operacoes'),H=require('../lib/historico'),P=require('../lib/painel'),N=require('../lib/nascimentos'),R=require('../lib/regras'),C=require('../lib/calc'),D=require('../lib/data'),U=require('../lib/util');
const ctx={sessao:{nome:'Teste',perfil:'NIR',setor:'',administrador:true}};
const restrito={sessao:{nome:'CCO',perfil:'SETOR',setor:'CCO'}};
const one=async(s,p)=>(await q(s,p)).rows[0];
async function bed(id,s){await q("INSERT INTO leitos(id_leito,setor_nome,numero_leito,status) VALUES($1,$2,$1,'Livre')",[id,s]);}
async function admit(setor,leito,tipo,nome,data='2026-01-10',hora='08:00'){const r=await O.registrarInternacao(ctx,{setor,leitoId:leito,tipoPaciente:tipo,nome,dataNascimento:'1995-05-01',sexo:tipo==='RN'?'M':'F',procedencia:'DOMICILIO',data,hora,tipoParto:'Normal'});const row=await one('SELECT id_paciente FROM internacoes WHERE id_internacao=$1',[r.idInternacao]);return {...r,idPaciente:row.id_paciente};}
async function move(id,tipo,destino,leito,data,hora='10:00',tp=''){return O.registrarMovimentacao(ctx,{idInternacao:id,tipoMovimento:tipo,destino,leitoDestinoId:leito,data,hora,tipoPaciente:tp});}
const hoje=U.formatarDataStr(new Date());

async function main(){
 await db.exec(fs.readFileSync(path.join(__dirname,'../db/schema.sql'),'utf8'));
 for(const f of fs.readdirSync(path.join(__dirname,'../db/migrations')).sort())await db.exec(fs.readFileSync(path.join(__dirname,'../db/migrations',f),'utf8'));
 for(const s of ['PPP','CCO','CPNI','ALCON 1','UTIN 1'])await q('INSERT INTO setores(id_setor,nome_setor) VALUES($1,$1) ON CONFLICT DO NOTHING',[s]);
 for(const [id,s] of [['P1','PPP'],['P2','PPP'],['P3','PPP'],['P4','PPP'],['P5','PPP'],['C1','CCO'],['A1','ALCON 1'],['A2','ALCON 1']])await bed(id,s);

 // 1) Alta comum: justificativa obrigatória, permissão, retorno ao leito anterior (Higienização).
 const m1=await admit('PPP','P1','MAE','Mãe Um','2026-01-10');
 const entrada1=await one('SELECT data_hora_entrada FROM internacoes WHERE id_internacao=$1',[m1.idInternacao]);
 await move(m1.idInternacao,'Alta','DOMICILIAR','',hoje,'10:00');
 let op=await O.obterOpcoesCancelamentoAlta(ctx,{idInternacao:m1.idInternacao});
 assert.equal(op.setor,'PPP');assert.equal(op.leitoAnterior.numeroLeito,'P1');assert.equal(op.leitoAnterior.disponivel,true);assert.equal(op.retornoAutomatico,true);
 assert.equal(op.leitosDisponiveis.some(l=>l.idLeito==='P1'),false);
 assert.equal((await one("SELECT status FROM leitos WHERE id_leito='P1'")).status,'Higienizacao');
 await assert.rejects(O.cancelarAlta(ctx,{idInternacao:m1.idInternacao,justificativa:'   '}),/justificativa/);
 await assert.rejects(O.cancelarAlta(ctx,{idInternacao:m1.idInternacao}),/justificativa/);
 await assert.rejects(O.obterOpcoesCancelamentoAlta(restrito,{idInternacao:m1.idInternacao}),/acesso a este setor/);
 await assert.rejects(O.cancelarAlta(restrito,{idInternacao:m1.idInternacao,justificativa:'teste'}),/acesso a este setor/);
 let hist=await H.obterHistoricoPaciente(ctx,m1.idPaciente);
 assert.equal(hist.internacoes[0].statusInternacao,'Alta');assert.equal(hist.internacoes[0].podeCancelarAlta,true);
 hist=await H.obterHistoricoPaciente(restrito,m1.idPaciente);
 assert.equal(hist.internacoes[0].podeCancelarAlta,false);
 let painel=await P.getPainelOperacionalData(ctx,'PPP');
 assert.equal(painel.resumo.altasHoje,1);assert.equal(painel.nascimentosHoje.total,0);assert.equal(painel.nascimentosHoje.masculinos,0);assert.equal(painel.nascimentosHoje.femininos,0);
 const res1=await O.cancelarAlta(ctx,{idInternacao:m1.idInternacao,justificativa:'Alta lançada por engano'});
 assert.equal(res1.success,true);assert.equal(res1.leitoId,'P1');assert.equal(res1.numeroLeito,'P1');
 const int1=await one('SELECT * FROM internacoes WHERE id_internacao=$1',[m1.idInternacao]);
 assert.equal(int1.status,'Ativo');assert.equal(int1.id_leito,'P1');assert.equal(int1.numero_leito,'P1');assert.deepEqual(int1.data_hora_entrada,entrada1.data_hora_entrada);
 const l1=await one("SELECT * FROM leitos WHERE id_leito='P1'");
 assert.equal(l1.status,'Ocupado');assert.equal(l1.id_paciente_atual,m1.idPaciente);
 assert.equal((await one("SELECT count(*)::int n FROM movimentacoes WHERE id_internacao=$1 AND tipo_movimento='Alta'",[m1.idInternacao])).n,0);
 const log=await one("SELECT * FROM logs WHERE acao='CANCELAR_ALTA' ORDER BY id DESC LIMIT 1");
 assert.ok(log.detalhes.includes('Alta lançada por engano'));assert.ok(log.detalhes.includes('P1'));
 hist=await H.obterHistoricoPaciente(ctx,m1.idPaciente);
 assert.equal(hist.internacoes[0].statusInternacao,'Ativo');assert.equal(hist.internacoes[0].tipoSaida,'');assert.equal(hist.internacoes[0].podeCancelarAlta,false);
 painel=await P.getPainelOperacionalData(ctx,'PPP');
 assert.equal(painel.resumo.altasHoje,0);assert.equal(painel.leitos.find(l=>l.ID_Leito==='P1').idInternacao,m1.idInternacao);
 await assert.rejects(O.obterOpcoesCancelamentoAlta(ctx,{idInternacao:m1.idInternacao}),/status Alta/);
 await assert.rejects(O.cancelarAlta(ctx,{idInternacao:m1.idInternacao,justificativa:'x'}),/status Alta/);

 // 2) Leito anterior ocupado: exige escolha de leito livre; leito ocupado/outro setor é rejeitado.
 const m2=await admit('PPP','P3','MAE','Mãe Dois','2026-01-11');
 const entrada2=await one('SELECT data_hora_entrada FROM internacoes WHERE id_internacao=$1',[m2.idInternacao]);
 await move(m2.idInternacao,'Alta','DOMICILIAR','',hoje,'11:00');
 await q("UPDATE leitos SET status='Livre' WHERE id_leito='P3'");
 const ocupante=await admit('PPP','P3','MAE','Ocupante','2026-01-12');
 op=await O.obterOpcoesCancelamentoAlta(ctx,{idInternacao:m2.idInternacao});
 assert.equal(op.leitoAnterior.disponivel,false);assert.equal(op.retornoAutomatico,false);
 assert.ok(op.leitosDisponiveis.some(l=>l.idLeito==='P4'));assert.equal(op.leitosDisponiveis.some(l=>l.idLeito==='P3'),false);
 await assert.rejects(O.cancelarAlta(ctx,{idInternacao:m2.idInternacao,justificativa:'Retorno'}),/ocupado/);
 await assert.rejects(O.cancelarAlta(ctx,{idInternacao:m2.idInternacao,justificativa:'Retorno',leitoId:'P3'}),/não está disponível/);
 await assert.rejects(O.cancelarAlta(ctx,{idInternacao:m2.idInternacao,justificativa:'Retorno',leitoId:'P1'}),/não está disponível/);
 await assert.rejects(O.cancelarAlta(ctx,{idInternacao:m2.idInternacao,justificativa:'Retorno',leitoId:'C1'}),/não pertence/);
 const res2=await O.cancelarAlta(ctx,{idInternacao:m2.idInternacao,justificativa:'Retorno em outro leito',leitoId:'P4'});
 assert.equal(res2.leitoId,'P4');
 const int2=await one('SELECT * FROM internacoes WHERE id_internacao=$1',[m2.idInternacao]);
 assert.equal(int2.status,'Ativo');assert.equal(int2.id_leito,'P4');assert.equal(int2.numero_leito,'P4');assert.deepEqual(int2.data_hora_entrada,entrada2.data_hora_entrada);
 const l4=await one("SELECT * FROM leitos WHERE id_leito='P4'");assert.equal(l4.status,'Ocupado');assert.equal(l4.id_paciente_atual,m2.idPaciente);
 const l3=await one("SELECT * FROM leitos WHERE id_leito='P3'");assert.equal(l3.status,'Ocupado');assert.equal(l3.id_paciente_atual,ocupante.idPaciente);

 // 3) Paciente com outra internação ativa não pode ter a alta cancelada.
 const m3=await admit('PPP','P5','MAE','Mãe Três','2026-01-13');
 await move(m3.idInternacao,'Alta','DOMICILIAR','',hoje,'12:00');
 await q("INSERT INTO internacoes(id_internacao,id_paciente,id_leito,numero_leito,setor_nome,data_hora_entrada,status) VALUES('INT_OUTRA',$1,NULL,'','PPP',$2,'Ativo')",[m3.idPaciente,hoje+' 13:00:00']);
 op=await O.obterOpcoesCancelamentoAlta(ctx,{idInternacao:m3.idInternacao});assert.equal(op.pacienteComOutraInternacaoAtiva,true);
 await assert.rejects(O.cancelarAlta(ctx,{idInternacao:m3.idInternacao,justificativa:'x'}),/outra internação ativa/);
 await q("DELETE FROM internacoes WHERE id_internacao='INT_OUTRA'");

 // 4) ALCON: retorno da Mãe ao leito compartilhado preserva o RN.
 const mA=await admit('ALCON 1','A1','MAE','Mãe Alcon','2026-01-10');
 const rA=await admit('ALCON 1','A1','RN','RN Alcon','2026-01-10');
 const resAlta=await move(mA.idInternacao,'Alta','DOMICILIAR','',hoje,'14:00');
 assert.equal(resAlta.altaMaeMantemRN,true);
 op=await O.obterOpcoesCancelamentoAlta(ctx,{idInternacao:mA.idInternacao});
 assert.equal(op.tipoPaciente,'MAE');assert.equal(op.leitoAnterior.disponivel,true);assert.equal(op.retornoAutomatico,true);
 await O.cancelarAlta(ctx,{idInternacao:mA.idInternacao,justificativa:'Retorno ALCON'});
 const intA=await one('SELECT * FROM internacoes WHERE id_internacao=$1',[mA.idInternacao]);assert.equal(intA.status,'Ativo');assert.equal(intA.id_leito,'A1');
 const lA=await one("SELECT * FROM leitos WHERE id_leito='A1'");
 assert.equal(lA.status,'Ocupado');assert.equal(lA.id_paciente_mae,mA.idPaciente);assert.equal(lA.id_paciente_rn,rA.idPaciente);
 assert.equal((await one('SELECT status FROM internacoes WHERE id_internacao=$1',[rA.idInternacao])).status,'Ativo');

 // 5) ALCON alta conjunta: cancelar a alta da Mãe remove o vínculo de alta do binômio e a mantém ativa.
 const mJ=await admit('ALCON 1','A2','MAE','Mãe Conjunta','2026-01-10');
 const rJ=await admit('ALCON 1','A2','RN','RN Conjunto','2026-01-10');
 await O.registrarMovimentacao(ctx,{idInternacao:mJ.idInternacao,tipoMovimento:'Alta',destino:'DOMICILIAR',data:hoje,hora:'15:00',altaBinomio:true});
 assert.equal((await one('SELECT status FROM internacoes WHERE id_internacao=$1',[rJ.idInternacao])).status,'Alta');
 assert.equal((await one('SELECT count(*)::int n FROM altas_binomio WHERE id_internacao_mae=$1',[mJ.idInternacao])).n,1);
 await O.cancelarAlta(ctx,{idInternacao:mJ.idInternacao,justificativa:'Retorno da alta conjunta'});
 assert.equal((await one('SELECT status FROM internacoes WHERE id_internacao=$1',[mJ.idInternacao])).status,'Ativo');
 assert.equal((await one('SELECT count(*)::int n FROM altas_binomio WHERE id_internacao_mae=$1 OR id_internacao_rn=$1',[mJ.idInternacao])).n,0);
 const lJ=await one("SELECT * FROM leitos WHERE id_leito='A2'");assert.equal(lJ.status,'Ocupado');assert.equal(lJ.id_paciente_mae,mJ.idPaciente);

 // 6) UEN: leito virtual extinto na alta é recriado no cancelamento, preservando a entrada.
 const u=await O.admitirVagaZeroUEN(ctx,{nome:'Mãe UEN',data:'2026-01-10',hora:'08:00',dataNascimento:'1995-01-01'});
 const intU0=await one('SELECT * FROM internacoes WHERE id_internacao=$1',[u.idInternacao]);
 await move(u.idInternacao,'Alta','DOMICILIAR','',hoje,'15:30');
 assert.equal((await q("SELECT * FROM leitos WHERE upper(setor_nome)='UEN'")).rowCount,0);
 op=await O.obterOpcoesCancelamentoAlta(ctx,{idInternacao:u.idInternacao});
 assert.equal(op.retornoAutomatico,true);assert.equal(op.leitoAnterior.existe,false);
 await assert.rejects(O.cancelarAlta(restrito,{idInternacao:u.idInternacao,justificativa:'x'}),/acesso a este setor/);
 const resU=await O.cancelarAlta(ctx,{idInternacao:u.idInternacao,justificativa:'Retorno UEN'});
 assert.equal(resU.setor,'UEN');assert.equal(resU.numeroLeito,'LT Extra-01');
 const intU=await one('SELECT * FROM internacoes WHERE id_internacao=$1',[u.idInternacao]);
 assert.equal(intU.status,'Ativo');assert.equal(intU.numero_leito,'LT Extra-01');assert.deepEqual(intU.data_hora_entrada,intU0.data_hora_entrada);
 const lU=await one('SELECT * FROM leitos WHERE id_leito=$1',[resU.leitoId]);
 assert.equal(lU.status,'Ocupado');assert.equal(lU.id_paciente_atual,intU0.id_paciente);

 // 7) Censo de leitos: card "Nascimentos Hoje" por setor obstétrico e por sexo.
 const base={idInternacao:m1.idInternacao,ordem:1,tipoParto:'Normal',parto:{F:25,R:'SIM',B:'10'},rn:{AS:hoje,W:'09:00',X:'Nascido Vivo',AA:'M',AB:2800,Y:8,Z:10}};
 await N.registrarNascimento(ctx,base);
 await N.registrarNascimento(ctx,{...base,ordem:2,rn:{...base.rn,AA:'F'}});
 painel=await P.getPainelOperacionalData(ctx,'PPP');
 assert.deepEqual(painel.nascimentosHoje,{total:2,masculinos:1,femininos:1});
 assert.deepEqual((await P.getPainelOperacionalData(ctx,'CCO')).nascimentosHoje,{total:0,masculinos:0,femininos:0});
 assert.deepEqual((await P.getPainelOperacionalData(ctx,'CPNI')).nascimentosHoje,{total:0,masculinos:0,femininos:0});
 assert.equal((await P.getPainelOperacionalData(ctx,'UTIN 1')).nascimentosHoje,null);

 // 8) Dashboard: cards de partos incluem contagem por Enfermeiro(a)s (uma vez por parto).
 const fixturePartos=[
  {id_parto:'p1',data_parto:'2026-09-01',data_nascimento:'2026-09-01',hora_nascimento:'10:00',condicao:'Nascido Vivo',dados:{AA:'M'},dados_parto:{AT:'ENFERMEIRO OBSTETRA'},tipo_parto:'Normal'},
  {id_parto:'p1',data_parto:'2026-09-01',data_nascimento:'2026-09-01',hora_nascimento:'10:05',condicao:'Nascido Vivo',dados:{AA:'F'},dados_parto:{AT:'ENFERMEIRO OBSTETRA'},tipo_parto:'Normal'},
  {id_parto:'p2',data_parto:'2026-09-02',data_nascimento:'2026-09-02',hora_nascimento:'11:00',condicao:'Nascido Vivo',dados:{AA:'F'},dados_parto:{AT:'ENFERMEIRO RESIDENTE'},tipo_parto:'Normal'},
  {id_parto:'p3',data_parto:'2026-09-03',data_nascimento:'2026-09-03',hora_nascimento:'12:00',condicao:'Nascido Vivo',dados:{AA:'M'},dados_parto:{AT:'ENFERMEIRO E RESIDENTE'},tipo_parto:'Normal'},
  {id_parto:'p4',data_parto:'2026-09-04',data_nascimento:'2026-09-04',hora_nascimento:'13:00',condicao:'Nascido Vivo',dados:{AA:'M'},dados_parto:{AT:'MÉDICO OBSTETRA'},tipo_parto:'Cesárea'},
  {id_parto:'p5',data_parto:'2026-09-05',data_nascimento:'2026-09-05',hora_nascimento:'14:00',condicao:'Nascido Vivo',dados:{AA:'F'},dados_parto:{},tipo_parto:'Normal'}
 ];
 const ag=N.agregar(fixturePartos,2026,9);
 assert.equal(ag.kpis.partos,5);assert.equal(ag.kpis.partosEnfermeiro,3);
 const anoHoje=Number(hoje.slice(0,4)),mesHoje=Number(hoje.slice(5,7));
 const mEnf=await admit('CCO','C1','MAE','Mãe Enfermeiro','2026-01-10');
 await N.registrarNascimento(ctx,{idInternacao:mEnf.idInternacao,ordem:1,tipoParto:'Normal',parto:{F:30,R:'SIM',B:'10',AT:'ENFERMEIRO OBSTETRA'},rn:{AS:hoje,W:'09:00',X:'Nascido Vivo',AA:'F',AB:3100,Y:9,Z:10}});
 const dashCco=await N.obterDashboardNascimentos(ctx,{setor:'CCO',ano:anoHoje,mes:mesHoje});
 assert.equal(dashCco.kpis.partos,1);assert.equal(dashCco.kpis.partosEnfermeiro,1);

 // 9) Evasões Hoje no painel ALCON: totais por turno (Diurno 07:00-18:59; Noturno 19:00-06:59).
 for(const s of ['ALCON 2'])await q('INSERT INTO setores(id_setor,nome_setor) VALUES($1,$1) ON CONFLICT DO NOTHING',[s]);
 for(const b of ['B1','B2','B3','B4'])await bed(b,'ALCON 2');
 const ev1=await admit('ALCON 2','B1','MAE','Evasão 06:59');
 const ev2=await admit('ALCON 2','B2','MAE','Evasão 07:00');
 const ev3=await admit('ALCON 2','B3','MAE','Evasão 18:59');
 const ev4=await admit('ALCON 2','B4','MAE','Evasão 19:00');
 await move(ev1.idInternacao,'Evasao','', '',hoje,'06:59');
 await move(ev2.idInternacao,'Evasao','', '',hoje,'07:00');
 await move(ev3.idInternacao,'Evasao','', '',hoje,'18:59');
 await move(ev4.idInternacao,'Evasao','', '',hoje,'19:00');
 const painelEv=await P.getPainelOperacionalData(ctx,'ALCON 2');
 assert.equal(painelEv.resumo.evasoesHoje,4);
 assert.equal(painelEv.resumo.evasoesDiurnoHoje,2);
 assert.equal(painelEv.resumo.evasoesNoturnoHoje,2);

 // 10) Relatório Gerencial: Internados no dia - Admissões - Saídas (Altas, Óbitos, Transferências, Evasões).
 assert.equal(R.rotuloSetor('UEN'),'Leito Extra CCO Neonatal');
 assert.equal(R.rotuloSetor(' uen '),'Leito Extra CCO Neonatal');
 assert.equal(R.rotuloSetor('CCO'),'CCO');
 const dadosRel=D.criarContexto();
 for(const b of ['N1','N2','N3','N4','N5','N6'])await bed(b,'CPNI');
 const pInt=await admit('CPNI','N1','MAE','Paciente Internado','2026-03-08','08:00');
 const pAlta=await admit('CPNI','N2','MAE','Paciente Alta','2026-03-10','09:00');
 const pObito=await admit('CPNI','N3','MAE','Paciente Óbito','2026-03-10','10:00');
 const pTransf=await admit('CPNI','N4','MAE','Paciente Transferido','2026-03-07','07:00');
 const pPast=await admit('CPNI','N5','MAE','Paciente Saída Anterior','2026-03-09','08:00');
 const pFuture=await admit('CPNI','N6','MAE','Paciente Futuro','2026-03-11','08:00');
 await q("UPDATE pacientes SET numero_prontuario='PRONT-INT', data_nascimento='1991-02-03' WHERE id_paciente=$1",[pInt.idPaciente]);
 await q("UPDATE internacoes SET procedencia='UEN', tipo_parto='Cesárea' WHERE id_internacao=$1",[pInt.idInternacao]);
 await move(pAlta.idInternacao,'Alta','DOMICILIAR','','2026-03-10','15:30');
 await move(pObito.idInternacao,'Obito','','','2026-03-10','16:00');
 await move(pPast.idInternacao,'Alta','DOMICILIAR','','2026-03-09','12:00');
 await q("INSERT INTO movimentacoes(id_movimentacao,id_internacao,tipo_movimento,data_hora_saida,destino,observacao) VALUES('MOV_TRANSF_FIX',$1,'Transferencia','2026-03-10 11:00:00','UEN','Transferência teste')",[pTransf.idInternacao]);
 await q("UPDATE internacoes SET status='Transferido' WHERE id_internacao=$1",[pTransf.idInternacao]);
 await assert.rejects(C.gerarRelatorioGerencial(dadosRel,{setor:'CPNI',dataInicial:'2026-03-09',dataFinal:'2026-03-10',indicador:'InternadosDia'}),/diário/);
 const rel=await C.gerarRelatorioGerencial(dadosRel,{setor:'CPNI',dataInicial:'2026-03-10',dataFinal:'2026-03-10',indicador:'InternadosDia'});
 assert.equal(rel.tipo,'internados_dia');
 assert.equal(rel.setor,'CPNI');
 assert.equal(rel.internados.total,4);
 assert.equal(rel.admissoes.total,2);
 assert.equal(rel.saidas.total,3);
 const nomesInt=rel.internados.linhas.map(l=>l.nome);
 assert.deepEqual(nomesInt,['Paciente Internado','Paciente Alta','Paciente Óbito','Paciente Transferido']);
 assert.equal(nomesInt.includes('Paciente Saída Anterior'),false);
 assert.equal(nomesInt.includes('Paciente Futuro'),false);
 const linhaInt=rel.internados.linhas[0];
 assert.equal(linhaInt.leito,'N1');
 assert.equal(linhaInt.dataNascimento,'1991-02-03');
 assert.equal(linhaInt.tipoParto,'Cesárea');
 assert.equal(linhaInt.prontuario,'PRONT-INT');
 assert.equal(linhaInt.setor,'CPNI');
 assert.equal(linhaInt.admissao,'08/03/2026 08:00');
 assert.equal(linhaInt.diasNoSetor,3);
 assert.equal(linhaInt.procedencia,'Leito Extra CCO Neonatal');
 assert.deepEqual(rel.admissoes.linhas.map(l=>l.nome),['Paciente Alta','Paciente Óbito']);
 assert.equal(rel.admissoes.linhas[0].diasNoSetor,1);
 assert.deepEqual(rel.saidas.linhas.map(l=>l.nome),['Paciente Transferido','Paciente Alta','Paciente Óbito']);
 assert.deepEqual(rel.saidas.linhas.map(l=>l.tipoSaida),['Transferência','Alta','Óbito']);
 assert.equal(rel.saidas.linhas[0].destino,'Leito Extra CCO Neonatal');
 assert.equal(rel.saidas.linhas[0].diasNoSetor,4);
 assert.equal(rel.saidas.linhas[1].diasNoSetor,1);
 assert.ok(rel.observacao.includes('Não corresponde ao saldo às 24h'));
 assert.ok(rel.rodape.includes('O dia da admissão conta como 1 dia'));
 const relEv=await C.gerarRelatorioGerencial(dadosRel,{setor:'ALCON 2',dataInicial:hoje,dataFinal:hoje,indicador:'InternadosDia'});
 assert.equal(relEv.internados.total,4);
 assert.equal(relEv.admissoes.total,0);
 assert.equal(relEv.saidas.total,4);
 assert.ok(relEv.saidas.linhas.every(l=>l.tipoSaida==='Evasão'));
 const relUen=await C.gerarRelatorioGerencial(dadosRel,{setor:'UEN',dataInicial:'2026-01-10',dataFinal:'2026-01-10',indicador:'InternadosDia'});
 assert.equal(relUen.setor,'Leito Extra CCO Neonatal');
 assert.equal(relUen.internados.total,1);
 assert.equal(relUen.internados.linhas[0].setor,'Leito Extra CCO Neonatal');
 assert.equal(relUen.admissoes.total,1);

 console.log('OK: cancelar alta (justificativa, permissão, leito anterior, leito ocupado, ALCON, UEN), Nascimentos Hoje, partos por enfermeiro(a)s, Evasões por turno e relatório Internados no dia.');
 await db.close();
}
main().catch(e=>{console.error(e);process.exit(1);});
