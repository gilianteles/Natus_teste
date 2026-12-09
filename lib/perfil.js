const {query}=require('./db');
async function obterMeuPerfil(ctx){
 const r=await query('SELECT nome,nome_completo,cargo,perfil,setor,foto_perfil FROM usuarios WHERE lower(nome)=lower($1)',[ctx.sessao.nome]);
 return r.rows[0];
}
async function salvarFotoPerfil(ctx,foto){
 if(typeof foto!=='string'||foto.length>180000|| (foto && (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(foto)||!foto.startsWith('data:image/jpeg;base64,/9j/'))))throw new Error('Foto JPEG inválida ou muito grande.');
 await query('UPDATE usuarios SET foto_perfil=$2 WHERE lower(nome)=lower($1)',[ctx.sessao.nome,foto]);
 return true;
}
async function sairTodos(ctx){await query('DELETE FROM sessoes WHERE lower(nome)=lower($1)',[ctx.sessao.nome]);return true;}
module.exports={obterMeuPerfil,salvarFotoPerfil,sairTodos};
