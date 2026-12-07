const {query}=require('./db');
const {ehPerfilNIR}=require('./regras');
const {formatarDataHoraStr,formatarDataStr}=require('./util');

async function listarPacientes(ctx, filtros={}) {
  const sessao=ctx.sessao;
  if (!sessao) throw new Error('Sessão expirada.');
  const termo=String(filtros.busca||'').trim().slice(0,120);
  const busca='%'+termo.replace(/[\\%_]/g, c=>'\\'+c)+'%';
  const pagina=Math.min(100000,Math.max(0,Math.floor(Number(filtros.pagina)||0)));
  const situacao=['ativos','encerrados'].includes(filtros.situacao)?filtros.situacao:'todos';
  const {rows}=await query(`SELECT i.id_internacao,p.nome,p.numero_prontuario,p.data_nascimento,i.tipo_paciente,i.setor_nome,
      COALESCE(NULLIF(i.numero_leito,''),l.numero_leito) AS leito,i.data_hora_entrada,i.status
    FROM internacoes i JOIN pacientes p ON p.id_paciente=i.id_paciente LEFT JOIN leitos l ON l.id_leito=i.id_leito
    WHERE ($1::boolean OR upper(trim(i.setor_nome))=upper(trim($2)))
    AND (p.nome ILIKE $3 OR p.numero_prontuario ILIKE $3)
    AND ($4='todos' OR ($4='ativos' AND i.status='Ativo') OR ($4='encerrados' AND i.status<>'Ativo'))
    ORDER BY (i.status='Ativo') DESC,p.nome,i.data_hora_entrada DESC,i.id_internacao
    LIMIT 31 OFFSET $5`,[ehPerfilNIR(sessao.perfil),sessao.setor||'',busca,situacao,pagina*30]);
  return {mais:rows.length>30, itens:rows.slice(0,30).map(r=>({...r,data_nascimento:formatarDataStr(r.data_nascimento),data_hora_entrada:formatarDataHoraStr(r.data_hora_entrada)}))};
}
module.exports={listarPacientes};
