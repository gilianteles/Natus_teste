# Natus · Radar SUS e ficha da maternidade

## Atualizar o Natus
Use a configuração PostgreSQL do Natus existente. Na pasta natus, com DATABASE_URL definida no ambiente, execute npm ci e npm run db:migrate antes de iniciar a nova versão. A migração acrescenta a tabela de resultados de exames. Para rodar localmente, use npm run dev.

## Carregar o Radar SUS
O motor DATASUS fornecido pelo Pulse usa node:sqlite. Use Node 24 no servidor do Radar e espaço persistente para os pacotes e o índice. No Windows o importador usa tar.exe com suporte a 7z. No Linux instale bsdtar (libarchive-tools). No macOS, disponibilize o executável bsdtar ou ajuste o caminho no importador.

1. Na pasta natus, execute node scripts/radar-sync.mjs para buscar e indexar o pacote mensal pelo FTP do DATASUS. A rede do servidor precisa permitir FTP passivo.
2. Para importar um pacote já baixado, coloque o arquivo original BDSIA no diretório data/datasus e execute node scripts/radar-sync.mjs NOME_DO_PACOTE.exe. Use o nome real, sem renomear. A extração lê o conteúdo compactado.
3. O índice fica em data/sus.sqlite. Se já tem um índice compatível do Pulse, use PULSO_SUS_DB_PATH com o caminho absoluto da cópia consistente. PULSO_DATASUS_DIR permite mudar a pasta dos pacotes.
4. Entre com perfil de gestão e abra Radar SUS. Confira a competência exibida. Para comparar meses são necessárias duas competências indexadas. Para atualizar pelo painel, use Sincronizar DATASUS com perfil Administrador. A lista de procedimentos acompanhados guarda os códigos neste navegador. O validador reproduz as regras SIA/BPA/APAC do Pulse. A conferência hospitalar de AIH continua no fluxo do SAME.

## Natus na Vercel
Hospede o serviço do Radar em um servidor com volume persistente. Nesse servidor, configure NATUS_RADAR_KEY com um segredo aleatório de pelo menos 32 caracteres e execute node scripts/radar-service.js. O serviço escuta 127.0.0.1:8787. Configure um proxy HTTPS para /consulta. HOST e PORT permitem ajustar a interface e a porta. Faça a importação no mesmo volume do serviço.

Na Vercel, configure NATUS_RADAR_URL com a URL HTTPS completa terminada em /consulta e NATUS_RADAR_KEY com o mesmo segredo. Publique a nova versão do Natus após a migração. Em instalação local única, deixe NATUS_RADAR_URL ausente para consultar o índice no próprio processo.

## Ficha por internação
Abra o prontuário pelo censo ou Kanban. A folha de rosto identifica o leito, o binômio e os dados ao nascer disponíveis. Cadastro & Triagem mostra o cadastro e os acolhimentos vinculados à internação e ao paciente. Em internações ativas, Editar cadastro da internação abre o editor do censo. O registro de acolhimento continua no módulo ACR.

Em Prontuário, a seleção de CID ou SIGTAP insere o código, a descrição e a competência nos campos Avaliação ou Plano da evolução SOAP. A equipe pode conferir a seleção antes de gravar. Em Exames, o resultado textual fica vinculado à internação com autor e horário de registro. Mãe e cada RN possuem fichas independentes.

---

## Guia passo a passo — Tabela de Exames, Radar SUS/SIGTAP e relatório mensal

Este roteiro instala os três recursos adaptados do Pulse ao Natus. Faça backup do banco PostgreSQL e da pasta `data/` antes de começar.

### 1. Tabela de Exames no prontuário eletrônico

1. Atualize o código e as dependências:
   ```bash
   cd natus
   npm ci
   ```
2. Aplique a migração do catálogo (cria `tabela_exames` e semeia 25 exames laboratoriais, de imagem, cardiologia e obstetrícia):
   ```bash
   npm run db:migrate
   ```
   A migração é idempotente: pode ser executada novamente sem duplicar exames.
3. Abra o prontuário de uma internação (censo ou Kanban → prontuário) e clique na aba **Exames**.
4. O campo **Exame** passa a exibir a lista `Tabela de Exames` (datalist) e atalhos clicáveis por categoria. O laudo/resultado continua em texto livre e é gravado em `exames_internacao`.
5. Para acrescentar um exame institucional, insira uma linha em `tabela_exames` com `id` único (prefixo `EXA-`), `nome`, `categoria`, `ordem` e `ativo = true`. Não é necessário alterar o código.

> Sem a migração, a aba Exames mostra o aviso de indisponibilidade e o formulário continua aceitando texto livre assim que a tabela existir.

### 2. Radar SUS e atualização do SIGTAP

O Radar usa o motor DATASUS do Pulse (`lib/datasus.mjs`). A versão do Natus agora também indexa **serviço/classificação** (`S_PASRV`) e os nomes de serviço/classificação (`S_CDN` tabelas 05 e 06), usados na conferência anti-glosa de BPA-I.

1. Requisitos do servidor do Radar:
   - Node 24 (por causa de `node:sqlite`) e volume persistente para `data/`.
   - Windows: `tar.exe` nativo (suporta 7z). Linux: instale `bsdtar` (`libarchive-tools`). macOS: disponibilize `bsdtar`.
   - Rede liberada para FTP passivo em `arpoador.datasus.gov.br:21`.
2. Instale dependências e rode a migração do Natus (o Radar lê o mesmo diretório do projeto):
   ```bash
   cd natus
   npm ci
   npm run db:migrate
   ```
3. Baixe e indexe a competência mais recente:
   ```bash
   node scripts/radar-sync.mjs
   ```
   Para importar um pacote já baixado, copie o `BDSIA<AAAAMM><rev>.exe` original para `data/datasus/` e rode:
   ```bash
   node scripts/radar-sync.mjs BDSIA202611a.exe
   ```
   O índice fica em `data/sus.sqlite`. Para reutilizar um índice do Pulse, defina `PULSO_SUS_DB_PATH` com o caminho absoluto de uma cópia consistente; `PULSO_DATASUS_DIR` muda a pasta dos pacotes.
4. Entre no Natus com perfil de gestão e abra **Radar SUS**:
   - **Status** mostra competência atual, contagens e pacotes importados. Na primeira consulta após esta atualização, o Natus preenche automaticamente `sus_pasrv`/`sus_servicos` a partir do pacote local mais recente, sem reindexar o restante.
   - **Sincronizar DATASUS** (perfil Administrador) baixa e indexa a competência mais nova.
   - **Acompanhamento/Comparar** exige duas competências indexadas para mostrar novos, revogados, reajustes e mudanças de regra.
   - **Validar** reproduz as regras SIA/BPA/APAC e, quando o chamador informa serviço/classificação, confere os pares aceitos em `S_PASRV`.
5. Se o Natus estiver na Vercel, hospede o Radar em servidor com volume persistente:
   ```bash
   NATUS_RADAR_KEY=<segredo com 32+ caracteres> node scripts/radar-service.js
   ```
   Configure `NATUS_RADAR_URL=https://seu-host/consulta` e o mesmo `NATUS_RADAR_KEY` na Vercel. Em instalação local única, deixe `NATUS_RADAR_URL` ausente.

### 3. Relatório mensal PPP/CCO (modelo ENTRADA)

1. Confirme a migração que cria `relatorios_mensais`:
   ```bash
   npm run db:migrate
   ```
2. A dependência `xlsx` agora é de produção (gera o arquivo no servidor). Rode `npm ci` após atualizar o `package.json`.
3. No censo, selecione o setor **PPP** ou **CCO**, escolha ano e mês nos filtros e abra a aba **Relatório mensal**.
4. Clique em **Gerar, salvar e baixar relatório mensal**. O Natus:
   - monta uma linha por RN (em gemelares, os dados maternos se repetem);
   - usa exatamente as 52 colunas da aba `ENTRADA` da planilha `PPP_CENSO_2026.xlsx`, com `MÊS` abreviado;
   - grava um retrato do mês em `relatorios_mensais` (único por setor/ano/mês/tipo) e baixa o `.xlsx`.
5. A lista **Relatórios salvos** permite baixar novamente qualquer mês já gerado, mesmo que os dados de origem mudem depois. Regerar o mesmo mês atualiza o retrato existente, sem duplicar.
6. O download é montado no servidor a partir do retrato salvo, garantindo reimpressão fiel para auditoria.

### 4. Verificação rápida

```bash
npm test
```

Os testes cobrem o catálogo/migrações, o quadro Kanban, os nascimentos e a geração do XLSX com 52 colunas. Para o teste de banco real (Kanban + ACR na admissão), use `npm run test:smoke:database` com o PostgreSQL de homologação configurado.
