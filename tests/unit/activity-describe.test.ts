import { describe, expect, it } from "vitest";
import { describeActivity } from "@/components/activity/activity-list";

describe("descrição das atividades", () => {
  it("diz qual tarefa de IA foi pedida", () => {
    expect(describeActivity({ action: "ai.task.create", entityType: "aiTask", metadata: { type: "MATCH_ANALYSIS", origin: "MANUAL" } })).toBe(
      "Tarefa de IA pedida · análise de compatibilidade",
    );
    expect(describeActivity({ action: "ai.task.cancel", entityType: "aiTask", metadata: null })).toBe("Tarefa de IA cancelada");
    expect(describeActivity({ action: "ai.task.create", entityType: "aiTask", metadata: { type: "OUTRA" } })).toBe("Tarefa de IA pedida");
  });

  it("não repete a entidade que o rótulo da ação já nomeia", () => {
    expect(describeActivity({ action: "operation.update", entityType: "operation" })).toBe("Operação de busca editada");
    expect(describeActivity({ action: "ai.credential.save", entityType: "aiCredential" })).toBe("Provedor de IA cadastrado");
    expect(describeActivity({ action: "ai.credential.pause", entityType: "aiCredential" })).toBe("Provedor de IA pausado");
    expect(describeActivity({ action: "ai.provider.order", entityType: null })).toBe("Ordem dos provedores de IA alterada");
    expect(describeActivity({ action: "ai.answer.create", entityType: "answer" })).toBe("Resposta adicionada ao banco");
    expect(describeActivity({ action: "profile.item.create", entityType: "experience" })).toBe("Item adicionado ao perfil · experiência");
  });
});
