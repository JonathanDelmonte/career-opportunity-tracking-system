import { describe, expect, it } from "vitest";
import { JsonList, JsonObject, jsonRows, jsonStream } from "@/lib/json-stream";

const text = (value: unknown) => new Response(jsonStream(value)).text();
const list = (...pages: unknown[][]) =>
  new JsonList(async function* () {
    yield* pages;
  });

describe("JSON em pedaços", () => {
  it("escreve o mesmo texto do JSON.stringify com recuo", async () => {
    const plain = {
      texto: 'aspas " e\nquebra de linha',
      vazio: "",
      nulo: null,
      data: new Date("2026-12-25T10:00:00Z"),
      lista: [1, [2, { a: [] }], "três"],
      objeto: { b: { c: true }, d: {} },
      semValor: undefined,
    };
    for (const value of [plain, [], {}, "só texto", 12, null, [[], {}]]) expect(await text(value)).toBe(JSON.stringify(value, null, 2));

    const lazy = new JsonObject({
      ...plain,
      calculado: async () => plain,
      semValorDepois: async () => undefined,
      pessoas: list([plain, { nome: "Ana" }], [], [() => new JsonObject({ nome: async () => "Caio", vagas: list([1], [2, 3]) })]),
      nenhuma: list([], []),
      vazio2: new JsonObject({ x: undefined }),
    });
    const same = { ...plain, calculado: plain, pessoas: [plain, { nome: "Ana" }, { nome: "Caio", vagas: [1, 2, 3] }], nenhuma: [], vazio2: {} };
    expect(await text(lazy)).toBe(JSON.stringify(same, null, 2));
  });

  it("só pede a página seguinte quando a anterior já saiu, e para quando a pessoa cancela", async () => {
    const asked: number[] = [];
    let closed = false;
    const pages = new JsonList(async function* () {
      try {
        for (let n = 0; n < 50; n++) {
          asked.push(n);
          yield ["x".repeat(70_000)];
        }
      } finally {
        closed = true;
      }
    });
    const reader = jsonStream(new JsonObject({ pages })).getReader();
    await reader.read();
    expect(asked.length).toBeLessThan(4);
    await reader.cancel();
    expect(closed).toBe(true);
    expect(asked.length).toBeLessThan(4);
  });

  it("uma falha no meio interrompe a leitura em vez de terminar o arquivo", async () => {
    const value = new JsonObject({ ok: "x".repeat(100_000), falha: () => Promise.reject(new Error("banco fora do ar")) });
    await expect(text(value)).rejects.toThrow("banco fora do ar");
  });

  it("linhas do banco em páginas: na ordem dos ids, sem as que sumiram no caminho", async () => {
    const loads: string[][] = [];
    const rows = jsonRows(
      async () => ["c", "a", "b", "sumiu", "d"].map((id) => ({ id })),
      async (ids) => {
        loads.push(ids);
        return ids.filter((id) => id !== "sumiu").sort().map((id) => ({ id, n: id.charCodeAt(0) }));
      },
      2,
    );
    expect(JSON.parse(await text(rows)).map((r: { id: string }) => r.id)).toEqual(["c", "a", "b", "d"]);
    expect(loads).toEqual([["c", "a"], ["b", "sumiu"], ["d"]]);
  });
});
