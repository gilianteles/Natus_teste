# Natus — Cancelar alta, registro de nascimento em etapas, detalhes do leito, Nascimentos Hoje e Relatório de Internados no Dia

Sem migração de banco: o cancelamento de alta reutiliza as tabelas existentes (`internacoes`, `leitos`, `movimentacoes`, `altas_binomio` e `logs`).

## 1. Cancelar alta no Histórico

- Na tela **Histórico**, cada internação com status **Alta** (do setor do usuário) exibe o botão **Cancelar Alta**.
- O modal exige **Justificativa** (obrigatória, até 1000 caracteres) e mostra o leito anterior e a entrada original.
- O paciente volta ao **leito anterior** se ele estiver Livre/Higienização (ou, no ALCON, com a vaga do integrante livre). Se o leito anterior estiver ocupado, o usuário escolhe um leito disponível do setor; sem leito disponível a operação é bloqueada.
- No Leito Extra CCO Neonatal (UEN), se o leito virtual foi extinto na alta, um novo leito virtual é criado automaticamente no retorno.
- A mesma internação é reativada preservando `data_hora_entrada`: os dias internados continuam contando da admissão original.
- A movimentação de Alta e o registro em `altas_binomio` são removidos; o cancelamento fica auditado em `logs` com a ação `CANCELAR_ALTA` e a justificativa.
- Bloqueios: somente status Alta; permissão de setor; paciente com outra internação ativa não pode ter a alta cancelada.

## 2. Registro de nascimento em duas etapas

- O formulário **Registro de nascimento** foi dividido em:
  1. **Mãe e parto**: seleção da mãe, tipo de parto e dados maternos/assistenciais do parto.
  2. **Dados do RN**: ordem, nome e dados do recém-nascido.
- Validação manual por etapa (campos obrigatórios destacados), com botões **Continuar**, **Voltar** e **Salvar nascimento**.
- O contrato de envio ao servidor permanece o mesmo.

## 3. Detalhes do Leito

- Os botões de ação foram movidos para o topo do modal, em uma barra fixa (sticky) durante a rolagem.
- Nos setores **PPP, CCO e CPNI**, o modal ganhou o botão **Registrar Nascimento**, que fecha os detalhes e abre o formulário de registro com a mãe já selecionada.

## 4. Nascimentos Hoje no painel (Censo de Leitos)

- Nos setores **PPP, CCO e CPNI**, o painel exibe o card **Nascimentos Hoje** com o total de nascimentos do dia (data do nascimento, fuso de Manaus) e a divisão por sexo (Masculino/Feminino).
- Calculado em `lib/painel.js` (`nascimentosHoje`) a partir de `nascimentos` + `partos`, com fallback para o sexo do cadastro do RN; em setores fora da lista o campo é `null`.

## 5. Ajustes visuais e Dashboard

- **Rótulo de leito sem duplicação:** exibições que prefixavam "Leito " agora reaproveitam o nome completo quando o leito já se chama "Leito 02" (modal Cancelar Alta, seleção de Mãe no Registro de nascimento, prontuário e mensagem de retorno da alta).
- **Partos por Enfermeiro(a)s:** adicionado card na Produção obstétrica do Dashboard (Visão Geral/mensal) com a quantidade de partos cujo campo **Quem assistiu ao parto?** é de enfermeiro(a) (Obstetra, Residente ou Enfermeiro e Residente), contando um parto gemelar uma única vez. Calculado em `lib/nascimentos.js` (`agregar`) e exibido por `public/natus-nascimentos.js`.

## 6. Setor UEN exibido como Leito Extra CCO Neonatal

- O nome exibido do setor **UEN** passa a ser **Leito Extra CCO Neonatal** em listas, cards, telas, gráficos, relatórios, opções de seleção e mensagens ao usuário.
- Valores internos, filtros, permissões e gravações continuam usando `UEN`; a troca é apenas de exibição.
- A regra compartilhada fica em `lib/regras.js` (`rotuloSetor`) e `public/natus-escape.js` (`NatusEscape.rotuloSetor`), com fallback nos módulos públicos.

## 7. Alinhamento dos indicadores do BI Gerencial

- Os cards **Giro de leitos e higienização** e **Movimentação do período** passam a usar uma grade fixa de três colunas por indicador (marcador, rótulo e valor), com valores alinhados à direita e números tabulares.
- Em telas menores, os cards continuam empilhando em uma coluna sem perder o alinhamento.

## 8. Evasões Hoje por turno

- O card **Evasões Hoje** (visível nos setores ALCON) passa a mostrar também a quantidade de evasões no **Diurno** (07:00–18:59) e no **Noturno** (19:00–06:59).
- Os totais são calculados em `lib/painel.js` a partir das movimentações de evasão do dia, pelo horário de saída.

## 9. Relatório Gerencial: Internados no dia - Admissões - Saídas

- Adicionada a opção **Internados no dia - Admissões - Saídas (Altas, Óbitos, Transferências)** no relatório gerencial, com data única (diária).
- O relatório entrega três tabelas no mesmo documento:
  - **Internados no dia:** pacientes presentes no setor em qualquer momento da data selecionada (inclusive admissões e saídas do dia).
  - **Admissões:** pacientes com entrada na data selecionada.
  - **Saídas:** movimentações de Alta, Óbito, Transferência e Evasão com saída na data selecionada.
- Colunas de Internados/Admissões: Leito, Nome do paciente, Data de nascimento, Tipo de parto, Prontuário, Setor, Admissão, Dias no setor e Procedência.
- Colunas de Saídas: Leito, Nome do paciente, Data de nascimento, Tipo de parto, Prontuário, Setor, Saída, Dias no setor, Tipo de saída e Destino.
- **Dias no setor** conta da admissão até a data final do relatório ou a saída (quando anterior), com o dia da admissão valendo 1.
- O relatório inclui texto explicativo sobre a regra de "internados no dia" e rodapé sobre a contagem de dias; a impressão usa orientação paisagem.

## Testes

- Teste isolado (PGlite em memória): `scripts/cancelar-alta-test.js`, incluído em `npm test`.
- Cobre justificativa obrigatória, permissão de setor, retorno ao leito anterior, leito anterior ocupado, bloqueio por outra internação ativa, ALCON (alta individual e conjunta), UEN (recriação de leito virtual), preservação da entrada original, card Nascimentos Hoje, partos por enfermeiro(a)s, Evasões Hoje por turno e o relatório **Internados no dia** (validação diária, regras de presença, admissões, saídas, dias no setor e rótulos exibidos).
