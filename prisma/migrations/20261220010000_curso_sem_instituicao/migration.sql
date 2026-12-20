-- Em muitos currículos o curso aparece só com o nome ("Informática básica"), sem dizer onde foi feito.
ALTER TABLE "Certification" ALTER COLUMN "issuer" DROP NOT NULL;
