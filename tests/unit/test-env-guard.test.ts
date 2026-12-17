import { describe, expect, it } from "vitest";
import { assertTestDatabaseUrl } from "../test-env";

describe("trava do banco de testes", () => {
  it("aceita apenas bancos cujo nome contém 'test'", () => {
    expect(() => assertTestDatabaseUrl("postgresql://u:p@localhost:5432/farol_test?schema=public")).not.toThrow();
    expect(() => assertTestDatabaseUrl("postgresql://u:p@db.example.com:5432/test_farol")).not.toThrow();
  });

  it("recusa o banco de uso real, URLs inválidas ou ausentes", () => {
    expect(() => assertTestDatabaseUrl("postgresql://u:p@localhost:5432/farol?schema=public")).toThrow(/Recusado/);
    expect(() => assertTestDatabaseUrl("postgresql://u:p@test.example.com:5432/producao")).toThrow(/Recusado/);
    expect(() => assertTestDatabaseUrl("não é uma url")).toThrow(/Recusado/);
    expect(() => assertTestDatabaseUrl(undefined)).toThrow(/Recusado/);
  });
});
