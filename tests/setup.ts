import { TEST_DATABASE_URL } from "./test-env";

// Ambiente de testes: banco dedicado e chave mestra fixa (nunca usar fora de testes).
process.env.DATABASE_URL = TEST_DATABASE_URL;
process.env.MASTER_KEY = "dGVzdC1rZXktdGVzdC1rZXktdGVzdC1rZXktdGVzdDE=";
process.env.STORAGE_DIR = process.env.TEST_STORAGE_DIR ?? "/tmp/farol-test-storage";
process.env.ALLOW_REGISTRATION = "false";
process.env.LOG_LEVEL = "silent";
(process.env as Record<string, string>).NODE_ENV = "test";
