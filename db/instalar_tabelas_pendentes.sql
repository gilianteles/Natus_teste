-- Instalação manual das estruturas pendentes (quando não for possível rodar npm run db:migrate).
-- Execute no editor SQL do provedor (Neon, Supabase, Vercel Postgres...).
-- É idempotente: pode ser executado mais de uma vez sem apagar dados.

CREATE TABLE IF NOT EXISTS exames_internacao (
  id uuid PRIMARY KEY,
  id_internacao text NOT NULL REFERENCES internacoes(id_internacao),
  nome text NOT NULL,
  resultado text NOT NULL,
  autor text NOT NULL,
  registrado_em timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'America/Manaus')
);
CREATE INDEX IF NOT EXISTS ix_exames_internacao ON exames_internacao(id_internacao, registrado_em);

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS foto_perfil text NOT NULL DEFAULT '';

CREATE TABLE IF NOT EXISTS ficha_alertas (
  id uuid PRIMARY KEY,
  id_internacao text NOT NULL REFERENCES internacoes(id_internacao),
  tipo text NOT NULL CHECK (tipo IN ('Alergia','Problema')),
  descricao text NOT NULL,
  autor text NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now(),
  resolvido_por text,
  resolvido_em timestamptz
);
CREATE INDEX IF NOT EXISTS ficha_alertas_internacao ON ficha_alertas(id_internacao);

CREATE TABLE IF NOT EXISTS tabela_exames (
  id text PRIMARY KEY,
  nome text NOT NULL UNIQUE,
  categoria text NOT NULL DEFAULT 'Laboratório',
  ativo boolean NOT NULL DEFAULT true,
  ordem integer NOT NULL DEFAULT 0,
  criado_em timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'America/Manaus')
);
CREATE INDEX IF NOT EXISTS ix_tabela_exames_categoria ON tabela_exames(categoria, ordem, nome);

CREATE TABLE IF NOT EXISTS relatorios_mensais (
  id text PRIMARY KEY,
  setor text NOT NULL,
  ano integer NOT NULL CHECK (ano BETWEEN 2000 AND 2100),
  mes integer NOT NULL CHECK (mes BETWEEN 1 AND 12),
  tipo text NOT NULL DEFAULT 'PPP_CCO',
  arquivo_nome text NOT NULL,
  dados jsonb NOT NULL DEFAULT '[]',
  resumo jsonb NOT NULL DEFAULT '{}',
  criado_por text NOT NULL,
  criado_em timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'America/Manaus'),
  atualizado_em timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'America/Manaus'),
  UNIQUE (setor, ano, mes, tipo)
);
CREATE INDEX IF NOT EXISTS ix_relatorios_mensais_periodo ON relatorios_mensais(setor, ano, mes);

-- Conferência após executar: as quatro colunas devem retornar o nome da tabela.
SELECT to_regclass('exames_internacao') AS exames_internacao,
       to_regclass('ficha_alertas') AS ficha_alertas,
       to_regclass('tabela_exames') AS tabela_exames,
       to_regclass('relatorios_mensais') AS relatorios_mensais;
