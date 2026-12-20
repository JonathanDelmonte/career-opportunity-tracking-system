-- "Currículo mestre" virou "Currículo principal" nas telas. Quem ficou com o nome padrão acompanha;
-- nomes escolhidos pela pessoa não mudam.
UPDATE "Resume" SET "title" = 'Currículo principal' WHERE "kind" = 'MASTER' AND "title" = 'Currículo mestre';

-- Rótulos automáticos das versões criadas ao baixar um arquivo.
UPDATE "ResumeVersion" SET "label" = 'PDF baixado' WHERE "origin" = 'EXPORT' AND "label" = 'Exportação PDF';
UPDATE "ResumeVersion" SET "label" = 'Word baixado' WHERE "origin" = 'EXPORT' AND "label" = 'Exportação DOCX';
