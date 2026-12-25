import { describe, expect, it, vi } from "vitest";
import { migrateDeploy, withConnectTimeout } from "../../scripts/lib/migrate-deploy.mjs";

const asleep = { status: 1, output: "Error: P1001: Can't reach database server at `db.example.com:5432`" };
const locked = { status: 1, output: "Error: P1002\n\nThe database server was reached but timed out.\nContext: Timed out trying to acquire a postgres advisory lock" };
const done = { status: 0, output: "All migrations have been successfully applied." };

function runner(...results: { status: number | null; output: string }[]) {
  const run = vi.fn(() => results.shift() ?? done);
  const waits: number[] = [];
  const logs: string[] = [];
  return { run, waits, logs, opts: { run, wait: async (ms: number) => void waits.push(ms), log: (m: string) => void logs.push(m) } };
}

describe("migrações na publicação", () => {
  it("espera o banco acordar e a outra migração terminar", async () => {
    const r = runner(asleep, locked, done);
    expect(await migrateDeploy(r.opts)).toBe(true);
    expect(r.run).toHaveBeenCalledTimes(3);
    expect(r.waits).toEqual([5000, 5000]);
    expect(r.logs[0]).toContain("tentativa 1 de 4");
  });

  it("não repete erro da própria migração nem migração que já falhou", async () => {
    for (const output of ["Error: P3018\n\nA migration failed to apply.", "Error: P3009\n\nmigrate found failed migrations", "Error: P1000: Authentication failed"]) {
      const r = runner({ status: 1, output });
      expect(await migrateDeploy(r.opts)).toBe(false);
      expect(r.run).toHaveBeenCalledTimes(1);
      expect(r.waits).toEqual([]);
    }
  });

  it("desiste depois de quatro tentativas", async () => {
    const r = runner(asleep, asleep, asleep, asleep, asleep);
    expect(await migrateDeploy(r.opts)).toBe(false);
    expect(r.run).toHaveBeenCalledTimes(4);
  });

  it("aumenta o prazo de conexão sem mexer no resto do endereço", () => {
    expect(withConnectTimeout("postgresql://u:p%40@h/db")).toBe("postgresql://u:p%40@h/db?connect_timeout=30");
    expect(withConnectTimeout("postgresql://u:p@h/db?sslmode=require")).toBe("postgresql://u:p@h/db?sslmode=require&connect_timeout=30");
    expect(withConnectTimeout("postgresql://u:p@h/db?connect_timeout=15")).toBe("postgresql://u:p@h/db?connect_timeout=15");
    expect(withConnectTimeout(undefined)).toBeUndefined();
  });
});
