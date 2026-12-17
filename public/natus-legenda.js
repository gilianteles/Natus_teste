/* Legenda Kanban por setor (planilha Legenda_Kanban_Setores_Maternidade.xlsx).
 * v / a = limite superior do verde / amarelo; acima de "a" é vermelho.
 * un 'h' = horas desde a entrada; 'd' = dias de internação (mesmo número exibido no card). */
(function (g) {
  var R = {
    'ADMISSAO': { un: 'h', v: 12, a: 24 }, 'PPP': { un: 'h', v: 6, a: 12 }, 'CPNI': { un: 'h', v: 24, a: 48 },
    'SRPA': { un: 'h', v: 2, a: 4 }, 'UEN': { un: 'h', v: 12, a: 24 },
    'UGAR': { un: 'd', v: 5, a: 6 }, 'ALCON': { un: 'd', v: 2, a: 3 }, 'UTI MATERNA': { un: 'd', v: 8, a: 9 },
    'UTI ADULTO': { un: 'd', v: 8, a: 9 }, 'UTIN 2': { un: 'd', v: 40, a: 42 }, 'UTIN 3': { un: 'd', v: 26, a: 28 },
    'UCINCO': { un: 'd', v: 20, a: 22 }, 'UCINCA': { un: 'd', v: 13, a: 15 }
  };
  var COR = { verde: 'Dentro do prazo', amarelo: 'Atenção: preparar alta', vermelho: 'Prazo excedido', cinza: 'Sem previsão de alta' };
  function chave(s) {
    s = String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase().replace(/\s+/g, ' ');
    if (s === 'LEITO EXTRA CCO NEONATAL') return 'UEN';
    if (/^ALCON|^ALOJ/.test(s)) return 'ALCON';
    if (s === 'P.P.P.') return 'PPP';
    if (s === 'C.P.N.I.') return 'CPNI';
    return s;
  }
  function selo(setor, entradaMs, dias) {
    var k = chave(setor);
    if (!entradaMs) return '';
    var cor, tempo = '';
    if (k === 'UTIN 1') cor = 'cinza'; // a legenda depende da previsão de alta, que o sistema ainda não registra
    else {
      var r = R[k];
      if (!r) return '';
      var n = r.un === 'h' ? Math.max(0, (Date.now() - entradaMs) / 3600000) : Number(dias) || 0;
      cor = (r.un === 'h' && r.v === n) || n < r.v || (r.un === 'd' && n <= r.v) ? 'verde' : n <= r.a ? 'amarelo' : 'vermelho';
      tempo = r.un === 'h' ? Math.floor(n) + ' h' : n + (n === 1 ? ' dia' : ' dias');
    }
    var icone = { verde: 'bi-check-circle-fill', amarelo: 'bi-exclamation-circle-fill', vermelho: 'bi-exclamation-triangle-fill', cinza: 'bi-calendar-question' }[cor];
    return '<span class="nt-legenda nt-legenda-' + cor + '" title="' + COR[cor] + '"><i class="bi ' + icone + '"></i>' + (tempo ? tempo + ' · ' : '') + COR[cor] + '</span>';
  }
  g.NatusLegenda = { selo: selo };
  if (typeof module !== 'undefined') module.exports = g.NatusLegenda;
})(typeof window !== 'undefined' ? window : globalThis);
