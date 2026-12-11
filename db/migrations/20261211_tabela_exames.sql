-- Tabela de exames (catálogo assistencial) — instalada junto ao Prontuário Eletrônico.
-- O catálogo sugere nomes padronizados no formulário de resultados; o laudo continua livre.
CREATE TABLE IF NOT EXISTS tabela_exames (
  id text PRIMARY KEY,
  nome text NOT NULL UNIQUE,
  categoria text NOT NULL DEFAULT 'Laboratório',
  ativo boolean NOT NULL DEFAULT true,
  ordem integer NOT NULL DEFAULT 0,
  criado_em timestamp NOT NULL DEFAULT (now() AT TIME ZONE 'America/Manaus')
);
CREATE INDEX IF NOT EXISTS ix_tabela_exames_categoria ON tabela_exames(categoria, ordem, nome);

INSERT INTO tabela_exames (id, nome, categoria, ordem) VALUES
  ('EXA-HEMOGRAMA', 'Hemograma completo', 'Laboratório', 10),
  ('EXA-GLICEMIA', 'Glicemia de jejum', 'Laboratório', 20),
  ('EXA-TIPAGEM', 'Tipagem sanguínea (ABO/Rh)', 'Laboratório', 30),
  ('EXA-COOMBS', 'Coombs indireto', 'Laboratório', 40),
  ('EXA-VDRL', 'VDRL / Sífilis', 'Laboratório', 50),
  ('EXA-HIV', 'Teste rápido de HIV', 'Laboratório', 60),
  ('EXA-HEPATITE', 'HBsAg / Hepatite B', 'Laboratório', 70),
  ('EXA-TOXO', 'Toxoplasmose (IgM/IgG)', 'Laboratório', 80),
  ('EXA-URINA', 'Urina tipo 1', 'Laboratório', 90),
  ('EXA-UROCULTURA', 'Urocultura', 'Laboratório', 100),
  ('EXA-HEMOGLOBINA', 'Hemoglobina glicada', 'Laboratório', 110),
  ('EXA-COLESTEROL', 'Colesterol total e frações', 'Laboratório', 120),
  ('EXA-TRIGLICERIDEOS', 'Triglicerídeos', 'Laboratório', 130),
  ('EXA-CREATININA', 'Creatinina', 'Laboratório', 140),
  ('EXA-TSH', 'TSH e T4 livre', 'Laboratório', 150),
  ('EXA-FERRITINA', 'Ferritina', 'Laboratório', 160),
  ('EXA-VITAMINA-D', 'Vitamina D', 'Laboratório', 170),
  ('EXA-USG-OBST', 'Ultrassonografia obstétrica', 'Imagem', 200),
  ('EXA-USG-TRANS', 'Ultrassonografia transvaginal', 'Imagem', 210),
  ('EXA-USG-ABDOME', 'Ultrassonografia de abdome total', 'Imagem', 220),
  ('EXA-RX-TORAX', 'Raio-X de tórax', 'Imagem', 230),
  ('EXA-RX-PELVE', 'Raio-X de pelve', 'Imagem', 240),
  ('EXA-ECG', 'Eletrocardiograma', 'Cardiologia', 300),
  ('EXA-CTG', 'Cardiotocografia (CTG)', 'Obstetrícia', 310),
  ('EXA-DOPPLER', 'Doppler obstétrico', 'Obstetrícia', 320)
ON CONFLICT (nome) DO NOTHING;
