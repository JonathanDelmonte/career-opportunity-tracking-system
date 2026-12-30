-- Até quando a página da candidatura espera pelas perguntas que o Farol está lendo no site da vaga.
ALTER TABLE "Application" ADD COLUMN "questionsUntil" TIMESTAMP(3);
