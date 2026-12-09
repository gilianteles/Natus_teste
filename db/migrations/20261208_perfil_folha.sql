ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS foto_perfil text NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS ficha_alertas(
 id uuid PRIMARY KEY, id_internacao text NOT NULL REFERENCES internacoes(id_internacao),
 tipo text NOT NULL CHECK(tipo IN ('Alergia','Problema')), descricao text NOT NULL,
 autor text NOT NULL, criado_em timestamptz NOT NULL DEFAULT now(), resolvido_por text, resolvido_em timestamptz
);
CREATE INDEX IF NOT EXISTS ficha_alertas_internacao ON ficha_alertas(id_internacao);
