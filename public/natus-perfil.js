(async()=>{
 const el=id=>document.getElementById(id);
 const rpc=(fn,...args)=>new Promise((ok,fail)=>google.script.run.withSuccessHandler(ok).withFailureHandler(fail)[fn](...args));
 let foto='';
 function mostrar(v){el('fotoPerfil').hidden=!v;if(v)el('fotoPerfil').src=v;}
 function erro(e){el('msgPerfil').textContent=e.message;}
 try{const p=await rpc('obterMeuPerfil');el('nomePerfil').textContent=p.nome_completo||p.nome;el('funcaoPerfil').textContent=[p.nome,p.cargo,p.perfil,p.setor].filter(Boolean).join(' · ');mostrar(p.foto_perfil);el('removerFoto').disabled=!p.foto_perfil;}catch(e){erro(e);}
 el('arquivoPerfil').onchange=async e=>{
   el('salvarFoto').disabled=true;const f=e.target.files[0];if(!f)return;
   try{if(f.size>8*1024*1024)throw Error('Escolha uma imagem de até 8 MB.');
     const img=await createImageBitmap(f),c=document.createElement('canvas');c.width=c.height=240;
     const lado=Math.min(img.width,img.height);c.getContext('2d').drawImage(img,(img.width-lado)/2,(img.height-lado)/2,lado,lado,0,0,240,240);img.close();
     foto=c.toDataURL('image/jpeg',0.83);mostrar(foto);el('salvarFoto').disabled=false;
   }catch(e){erro(e);}
 };
 async function salvar(v){try{await rpc('salvarFotoPerfil',v);mostrar(v);el('msgPerfil').textContent='Perfil atualizado.';el('salvarFoto').disabled=true;el('removerFoto').disabled=!v;el('arquivoPerfil').value='';}catch(e){erro(e);}}
 el('salvarFoto').onclick=()=>salvar(foto);el('removerFoto').onclick=()=>salvar('');
 el('sairTodos').onclick=async()=>{if(confirm('Encerrar todas as suas sessões, inclusive esta?'))try{await rpc('sairTodos');location.replace('/');}catch(e){erro(e);}};
})();
