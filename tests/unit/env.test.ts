import { afterEach, describe, expect, it } from "vitest";
import { defaultAppUrl, env, resetEnvCache } from "@/lib/env";

const NAMES = ["INVITE_CODE", "STORAGE_DRIVER", "VERCEL", "APP_URL", "VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL"] as const;
const saved = Object.fromEntries(NAMES.map((n) => [n, process.env[n]]));

function setEnv(values: Partial<Record<(typeof NAMES)[number], string>>) {
  for (const name of NAMES) delete process.env[name];
  Object.assign(process.env, values);
  resetEnvCache();
}

afterEach(() => {
  for (const name of NAMES) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
  resetEnvCache();
});

describe("configuração de ambiente", () => {
  it("URL pública: APP_URL, senão o domínio de produção da Vercel, senão o endereço local", () => {
    expect(defaultAppUrl({})).toBe("http://localhost:3000");
    expect(defaultAppUrl({ VERCEL_URL: "farol-abc123.vercel.app" })).toBe("https://farol-abc123.vercel.app");
    expect(defaultAppUrl({ VERCEL_URL: "farol-abc123.vercel.app", VERCEL_PROJECT_PRODUCTION_URL: "farol.vercel.app" })).toBe(
      "https://farol.vercel.app",
    );

    setEnv({ VERCEL: "1", VERCEL_PROJECT_PRODUCTION_URL: "farol.vercel.app" });
    expect(env().APP_URL).toBe("https://farol.vercel.app");
    setEnv({ VERCEL: "1", VERCEL_PROJECT_PRODUCTION_URL: "farol.vercel.app", APP_URL: "https://farol.example.com" });
    expect(env().APP_URL).toBe("https://farol.example.com");
  });

  it("armazenamento: banco na Vercel, disco nos demais casos, salvo escolha explícita", () => {
    setEnv({});
    expect(env()).toMatchObject({ STORAGE_DRIVER: "local", ON_VERCEL: false });
    setEnv({ VERCEL: "1" });
    expect(env()).toMatchObject({ STORAGE_DRIVER: "database", ON_VERCEL: true });
    setEnv({ VERCEL: "1", STORAGE_DRIVER: "local" });
    expect(env().STORAGE_DRIVER).toBe("local");
    setEnv({ STORAGE_DRIVER: "s3" });
    expect(() => env()).toThrow(/STORAGE_DRIVER/);
  });

  it("INVITE_CODE: vazio equivale a não definido; curto demais é recusado", () => {
    setEnv({ INVITE_CODE: "   " });
    expect(env().INVITE_CODE).toBeUndefined();
    setEnv({ INVITE_CODE: "curto" });
    expect(() => env()).toThrow(/INVITE_CODE precisa ter pelo menos 12 caracteres/);
    setEnv({ INVITE_CODE: "  um código bem longo  " });
    expect(env().INVITE_CODE).toBe("um código bem longo");
  });
});
