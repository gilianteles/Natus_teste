const { query, transacao } = require('./db');
const { hashToken } = require('./http-security');
const { hashSenha, conferirSenha, SESSAO_HORAS } = require('./auth');
const { registrarLog } = require('./log');
const S = v => String(v == null ? '' : v).trim();
const SENHA_MIN = 6;

async function obterMeuPerfil(ctx) {
  const r = await query(`SELECT nome, nome_completo, cargo, perfil, setor, foto_perfil, email, telefone, administrador, criado_em
    FROM usuarios WHERE lower(nome)=lower($1)`, [ctx.sessao.nome]);
  return r.rows[0];
}

async function salvarFotoPerfil(ctx, foto) {
  if (typeof foto !== 'string' || foto.length > 180000 || (foto && (!/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(foto) || !foto.startsWith('data:image/jpeg;base64,/9j/'))))
    throw new Error('Foto JPEG inválida ou muito grande.');
  await query('UPDATE usuarios SET foto_perfil=$2 WHERE lower(nome)=lower($1)', [ctx.sessao.nome, foto]);
  await registrarLog(null, ctx.sessao.nome, 'ALTERAR_FOTO_PERFIL', foto ? 'Foto do perfil atualizada.' : 'Foto do perfil removida.');
  return true;
}

/* Troca de senha pelo próprio usuário. Confere a senha atual, grava o novo hash scrypt e
 * derruba as demais sessões (a sessão usada nesta troca é preservada). */
async function alterarSenha(ctx, dados) {
  if (!ctx || !ctx.sessao || !S(ctx.sessao.nome)) throw new Error('Sessão inválida ou expirada. Faça login novamente.');
  dados = dados || {};
  const atual = S(dados.senhaAtual);
  const nova = S(dados.novaSenha);
  const confirmar = S(dados.confirmarSenha != null ? dados.confirmarSenha : dados.confirmacao);
  if (!atual || !nova) throw new Error('Informe a senha atual e a nova senha.');
  if (confirmar && confirmar !== nova) throw new Error('A confirmação não confere com a nova senha.');
  if (nova.length < SENHA_MIN) throw new Error(`A nova senha deve ter ao menos ${SENHA_MIN} caracteres.`);
  if (nova.length > 200) throw new Error('A nova senha é muito longa.');
  if (nova === atual) throw new Error('A nova senha precisa ser diferente da senha atual.');

  return transacao(async c => {
    const u = (await c.query('SELECT nome, senha_hash FROM usuarios WHERE lower(nome)=lower($1) FOR UPDATE', [S(ctx.sessao.nome)])).rows[0];
    if (!u) throw new Error('Usuário não encontrado.');
    if (!conferirSenha(atual, u.senha_hash)) throw new Error('A senha atual está incorreta.');
    // O trigger de segurança `natus_usuario_revogar` apaga TODAS as sessões quando o hash muda.
    // Guardamos a sessão atual antes do UPDATE para reabri-la logo depois, sem derrubar este acesso.
    const tokenAtual = ctx.token ? hashToken(ctx.token) : '';
    const sessaoAtual = tokenAtual
      ? (await c.query('SELECT token, nome, perfil, setor, administrador FROM sessoes WHERE token=$1', [tokenAtual])).rows[0]
      : null;
    await c.query('UPDATE usuarios SET senha_hash=$2, atualizado_em=now() AT TIME ZONE \'America/Manaus\' WHERE lower(nome)=lower($1)', [u.nome, hashSenha(nova)]);
    // Fallback para bancos sem o trigger: encerra as demais sessões e mantém a atual.
    if (tokenAtual) await c.query('DELETE FROM sessoes WHERE lower(nome)=lower($1) AND token<>$2', [u.nome, tokenAtual]);
    else await c.query('DELETE FROM sessoes WHERE lower(nome)=lower($1)', [u.nome]);
    if (sessaoAtual) {
      await c.query(`INSERT INTO sessoes (token, nome, perfil, setor, administrador, expira_em)
        VALUES ($1,$2,$3,$4,$5, now() + ($6 || ' hours')::interval)
        ON CONFLICT (token) DO UPDATE SET expira_em=excluded.expira_em`,
        [sessaoAtual.token, sessaoAtual.nome, sessaoAtual.perfil, sessaoAtual.setor || '', !!sessaoAtual.administrador, String(SESSAO_HORAS)]);
    }
    await registrarLog(c, u.nome, 'ALTERAR_SENHA', 'Senha alterada pelo próprio usuário; demais sessões encerradas.');
    return { success: true };
  });
}

async function sairTodos(ctx) {
  await query('DELETE FROM sessoes WHERE lower(nome)=lower($1)', [ctx.sessao.nome]);
  return true;
}

module.exports = { obterMeuPerfil, salvarFotoPerfil, alterarSenha, sairTodos };
