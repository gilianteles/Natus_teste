CREATE TABLE IF NOT EXISTS exames_internacao (
  id uuid PRIMARY KEY,
  id_internacao text NOT NULL REFERENCES internacoes(id_internacao),
  nome text NOT NULL,
  resultado text NOT NULL,
  autor text NOT NULL,
  registrado_em timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'America/Manaus')
);
CREATE INDEX IF NOT EXISTS ix_exames_internacao ON exames_internacao(id_internacao, registrado_em);
