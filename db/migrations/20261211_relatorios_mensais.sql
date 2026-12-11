-- Relatórios mensais completos (modelo ENTRADA da planilha PPP/CENSO).
-- A geração grava um retrato do mês para reimpressão/auditoria, sem depender de recomputar os dados.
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
