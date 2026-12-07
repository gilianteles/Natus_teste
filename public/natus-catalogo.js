// A seleção explícita insere a referência na evolução e no histórico versionado do SOAP.
for (const [suffix,type,target] of [['Cid','cid','soapA'],['Sigtap','sigtap','soapP']]) {
  const input=document.getElementById('busca'+suffix),list=document.getElementById('lista'+suffix);
  let timer,sequence=0;
  function reset(){clearTimeout(timer);sequence++;input.value='';list.replaceChildren();}
  document.getElementById('modalEvolucaoSOAP').addEventListener('hidden.bs.modal',reset);
  input.oninput=()=>{
    clearTimeout(timer);list.replaceChildren();const n=++sequence,q=input.value.trim();
    if(q.length<2)return;
    timer=setTimeout(()=>google.script.run.withSuccessHandler(data=>{
      if(n!==sequence)return;
      const items=type==='cid'?data.cids:data.procedures;
      list.textContent=items.length?'':data.competencia?'Nenhum resultado.':'Base SUS ainda não importada.';
      for(const item of items){
        const b=document.createElement('button');b.type='button';b.className='btn btn-light btn-sm d-block text-start w-100';
        b.textContent=item.codigo+' · '+item.descricao;
        b.onclick=()=>{const field=document.getElementById(target);
          field.value+=(field.value?'\n':'')+(type==='cid'?'CID-10':'SIGTAP')+' '+b.textContent+' ('+data.competenciaLabel+')';reset();};
        list.append(b);
      }
    }).withFailureHandler(()=>{if(n===sequence)list.textContent='Catálogo indisponível.';}).consultarRadar('catalogo',{q,type,limit:6}),300);
  };
}
