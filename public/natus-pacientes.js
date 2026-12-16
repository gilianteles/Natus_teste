(() => {
  const el=id=>document.getElementById(id);
  const rotuloSetor=v=>(window.NatusEscape&&NatusEscape.rotuloSetor)?NatusEscape.rotuloSetor(v):(String(v??'').trim().toUpperCase()==='UEN'?'Leito Extra CCO Neonatal':String(v??''));
  let pagina=0,versao=0,filtro={situacao:'ativos'};
  function carregar(){
    const v=++versao;
    el('lista').replaceChildren();el('aviso').textContent='Carregando pacientes…';
    el('anterior').disabled=el('proxima').disabled=true;
    google.script.run.withSuccessHandler(({itens,mais})=>{
      if(v!==versao)return;
      for(const p of itens){
        const row=el('lista').insertRow();
        for(const valor of [[p.nome,p.tipo_paciente,p.data_nascimento].filter(Boolean).join(' · '),p.numero_prontuario,[rotuloSetor(p.setor_nome),p.leito].filter(Boolean).join(' / '),p.data_hora_entrada,p.status])row.insertCell().textContent=valor||'—';
        const link=document.createElement('a');link.textContent='Abrir prontuário';link.href='/?'+new URLSearchParams({view:'prontuario',id:p.id_internacao});row.insertCell().append(link);
      }
      el('aviso').textContent=itens.length?'Página '+(pagina+1)+' · '+itens.length+' internações':'Nenhuma internação encontrada com esses filtros.';
      el('anterior').disabled=pagina===0;el('proxima').disabled=!mais;
    }).withFailureHandler(e=>{if(v===versao){el('aviso').textContent=e.message;el('anterior').disabled=pagina===0;}}).listarPacientes({...filtro,pagina});
  }
  el('filtro').onsubmit=e=>{e.preventDefault();filtro=Object.fromEntries(new FormData(e.currentTarget));pagina=0;carregar();};
  el('anterior').onclick=()=>{pagina--;carregar();};el('proxima').onclick=()=>{pagina++;carregar();};carregar();
})();
