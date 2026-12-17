// Ambiente de testes: banco dedicado e chave mestra fixa (nunca usar fora de testes).
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ?? "postgresql://farol:farol_dev_password@localhost:5432/farol_test?schema=public";
process.env.MASTER_KEY = "dGVzdC1rZXktdGVzdC1rZXktdGVzdC1rZXktdGVzdDE=";
process.env.STORAGE_DIR = process.env.TEST_STORAGE_DIR ?? "/tmp/farol-test-storage";
process.env.LOG_LEVEL = "silent";
(process.env as Record<string, string>).NODE_ENV = "test";
