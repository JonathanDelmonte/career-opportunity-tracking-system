import { ChartLine } from "lucide-react";
import type { Readiness } from "@/modules/market/readiness";
import { TaskRefresher } from "@/components/ai/task-refresher";
import { EmptyState, Notice } from "@/components/ui/layout";

/** Primeira leitura das fontes: a tela se atualiza sozinha conforme os números chegam. */
export function ReadingState({ readiness }: { readiness: Readiness }) {
  const { ready, total, reading } = readiness;
  if (ready === total) return null;
  const missing = total - ready;
  return (
    <>
      <TaskRefresher active={reading} />
      {ready === 0 ? (
        <div className="surface">
          <EmptyState
            icon={<ChartLine />}
            title={reading ? "Lendo as fontes pela primeira vez" : "As fontes ainda não responderam"}
            description={
              reading
                ? "O Farol está buscando os números direto de quem publica: Banco Mundial, OIT, Eurostat, IBGE e outros. Leva cerca de um minuto, e a página se atualiza sozinha."
                : "Nenhuma fonte de mercado pôde ser lida até agora. O Farol tenta de novo sozinho; veja o motivo em Fontes e método."
            }
          />
        </div>
      ) : (
        <Notice tone={reading ? "accent" : "warning"} className="mb-4">
          {reading
            ? `Ainda ${missing === 1 ? "falta ler 1 fonte" : `faltam ler ${missing} fontes`}. A página se atualiza sozinha.`
            : `${missing === 1 ? "Uma fonte ainda não pôde ser lida" : `${missing} fontes ainda não puderam ser lidas`}, então alguns quadros podem faltar. O motivo está em Fontes e método.`}
        </Notice>
      )}
    </>
  );
}
