/* Meu perfil: foto, dados, troca de senha, tema e encerramento de sessões. */
(function () {
  'use strict';
  var el = function (id) { return document.getElementById(id); };
  var rotuloSetor = function (v) { return (window.NatusEscape && NatusEscape.rotuloSetor) ? NatusEscape.rotuloSetor(v) : (String(v == null ? '' : v).trim().toUpperCase() === 'UEN' ? 'Leito Extra CCO Neonatal' : String(v == null ? '' : v)); };
  var rpc = function (fn) {
    var a = Array.prototype.slice.call(arguments, 1);
    return new Promise(function (ok, fail) {
      google.script.run.withSuccessHandler(ok).withFailureHandler(fail)[fn].apply(null, a);
    });
  };
  var fotoAtual = '';
  var nomeAtual = '';

  function iniciais(nome) {
    var p = String(nome || '?').replace(/^(dra?\.?|enf\.?)\s+/i, '').trim().split(/\s+/).filter(Boolean);
    if (!p.length) return '?';
    return ((p[0][0] || '') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase();
  }
  function mensagem(id, texto, tipo) {
    var box = el(id); if (!box) return;
    box.textContent = texto || '';
    box.className = 'mp2-msg' + (tipo ? ' ' + tipo : '');
  }
  function mostrarFoto(v) {
    fotoAtual = v || '';
    var img = el('fotoPerfil'), ini = el('mpIniciais');
    if (fotoAtual) { img.src = fotoAtual; img.hidden = false; ini.hidden = true; }
    else { img.removeAttribute('src'); img.hidden = true; ini.hidden = false; ini.textContent = iniciais(nomeAtual); }
    el('removerFoto').disabled = !fotoAtual;
  }

  function carregar(dados) {
    var p = dados || {};
    nomeAtual = p.nome_completo || p.nome || '';
    el('nomePerfil').textContent = nomeAtual || 'Seu nome';
    el('funcaoPerfil').textContent = [p.cargo, p.perfil, rotuloSetor(p.setor)].filter(Boolean).join(' · ');
    el('dadoNome').textContent = p.nome_completo || '—';
    el('dadoLogin').textContent = p.nome || '—';
    el('dadoPerfil').textContent = p.perfil || '—';
    el('dadoSetor').textContent = rotuloSetor(p.setor) || '—';
    el('dadoCargo').textContent = p.cargo || '—';
    el('dadoEmail').textContent = p.email || '—';
    el('dadoTelefone').textContent = p.telefone || '—';
    var tags = el('mp2Tags'); tags.innerHTML = '';
    [['Perfil: ' + (p.perfil || '—'), 't-azul'], [rotuloSetor(p.setor) || '', 't-menta'], [p.administrador ? 'Administrador' : '', 't-ambar']]
      .filter(function (x) { return x[0] && x[0] !== 'Perfil: —'; })
      .forEach(function (x) {
        var s = document.createElement('span'); s.className = 'mp2-tag ' + x[1]; s.textContent = x[0]; tags.append(s);
      });
    mostrarFoto(p.foto_perfil || '');
  }

  /* Reduz a foto para 240x240 (JPEG) antes de enviar — mesmo limite da API. */
  function comprimir(file) {
    return new Promise(function (ok, fail) {
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return fail(new Error('Use uma foto JPG, PNG ou WEBP.'));
      if (file.size > 8 * 1024 * 1024) return fail(new Error('Escolha uma imagem de até 8 MB.'));
      var leitor = new FileReader();
      leitor.onload = function () {
        var img = new Image();
        img.onload = function () {
          try {
            var c = document.createElement('canvas'); c.width = c.height = 240;
            var lado = Math.min(img.width, img.height);
            c.getContext('2d').drawImage(img, (img.width - lado) / 2, (img.height - lado) / 2, lado, lado, 0, 0, 240, 240);
            ok(c.toDataURL('image/jpeg', 0.84));
          } catch (e) { fail(new Error('Não foi possível processar esta imagem. Tente outro arquivo JPG ou PNG.')); }
        };
        img.onerror = function () { fail(new Error('Não foi possível ler esta imagem. Use um arquivo JPG ou PNG.')); };
        img.src = String(leitor.result || '');
      };
      leitor.onerror = function () { fail(new Error('Não foi possível abrir o arquivo. Tente novamente.')); };
      leitor.readAsDataURL(file);
    });
  }

  async function salvarFoto(v) {
    el('escolherFoto').disabled = true;
    el('statusFoto').textContent = 'Salvando foto…';
    try {
      await rpc('salvarFotoPerfil', v);
      mostrarFoto(v);
      el('statusFoto').textContent = v ? 'Foto atualizada.' : 'Foto removida.';
      mensagem('msgPerfil', 'Perfil atualizado.', 'ok');
    } catch (e) {
      el('statusFoto').textContent = '';
      mensagem('msgPerfil', e.message || 'Não foi possível salvar a foto.', 'erro');
    } finally {
      el('escolherFoto').disabled = false;
      el('arquivoPerfil').value = '';
    }
  }

  function pintarTema() {
    var t = (window.NatusUI && NatusUI.temaAtual) ? NatusUI.temaAtual() : 'light';
    el('temaClaro').setAttribute('aria-checked', String(t === 'light'));
    el('temaEscuro').setAttribute('aria-checked', String(t === 'dark'));
  }

  function forcaSenha(v) {
    var n = String(v || '').length;
    if (!n) return '';
    if (n < 6) return 'Muito curta — use ao menos 6 caracteres.';
    if (n < 10) return 'Senha razoável. Misture letras, números e símbolos.';
    return 'Senha forte.';
  }

  async function trocarSenha(e) {
    e.preventDefault();
    var atual = el('senhaAtual').value, nova = el('novaSenha').value, conf = el('confirmarSenha').value;
    mensagem('msgSenha', '', '');
    if (!atual || !nova) return mensagem('msgSenha', 'Informe a senha atual e a nova senha.', 'erro');
    if (nova !== conf) return mensagem('msgSenha', 'A confirmação não confere com a nova senha.', 'erro');
    if (nova.length < 6) return mensagem('msgSenha', 'A nova senha deve ter ao menos 6 caracteres.', 'erro');
    var btn = el('salvarSenha'); btn.disabled = true; btn.textContent = 'Alterando…';
    try {
      await rpc('alterarSenha', { senhaAtual: atual, novaSenha: nova, confirmarSenha: conf });
      el('formSenha').reset(); el('senhaForca').textContent = '';
      mensagem('msgSenha', 'Senha alterada. As outras sessões foram encerradas.', 'ok');
    } catch (err) {
      mensagem('msgSenha', err.message || 'Não foi possível alterar a senha.', 'erro');
    } finally {
      btn.disabled = false; btn.textContent = 'Alterar senha';
    }
  }

  async function iniciar() {
    pintarTema();
    document.addEventListener('natus:theme', pintarTema);
    el('escolherFoto').onclick = function () { el('arquivoPerfil').click(); };
    el('arquivoPerfil').onchange = async function (ev) {
      var f = ev.target.files && ev.target.files[0];
      if (!f) return;
      try {
        el('statusFoto').textContent = 'Preparando foto…';
        var data = await comprimir(f);
        mostrarFoto(data);
        await salvarFoto(data);
      } catch (err) {
        el('statusFoto').textContent = '';
        mensagem('msgPerfil', err.message || 'Não foi possível usar esta imagem.', 'erro');
      }
    };
    el('removerFoto').onclick = function () {
      if (fotoAtual && confirm('Remover sua foto do perfil?')) salvarFoto('');
    };
    el('temaClaro').onclick = function () { NatusUI.definirTema('light', true); };
    el('temaEscuro').onclick = function () { NatusUI.definirTema('dark', true); };
    el('formSenha').addEventListener('submit', trocarSenha);
    el('novaSenha').addEventListener('input', function () { el('senhaForca').textContent = forcaSenha(this.value); });
    el('sairTodos').onclick = async function () {
      if (!confirm('Encerrar todas as suas sessões, inclusive esta?')) return;
      try { await rpc('sairTodos'); location.replace('/'); }
      catch (e) { mensagem('msgPerfil', e.message || 'Não foi possível encerrar as sessões.', 'erro'); }
    };
    try { carregar(await rpc('obterMeuPerfil')); }
    catch (e) { mensagem('msgPerfil', e.message || 'Não foi possível carregar seu perfil.', 'erro'); }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
