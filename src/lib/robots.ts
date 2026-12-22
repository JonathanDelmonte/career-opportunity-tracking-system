/**
 * Leitura do robots.txt (RFC 9309) para as conferências automáticas de páginas de eventos: antes de reler
 * uma página sem a pessoa por perto, o Farol confere se o site permite.
 */

interface Rule {
  allow: boolean;
  pattern: string;
}

/** Regras do grupo que vale para o agente: o grupo com o nome dele ou, sem um, o de "*". */
function rulesFor(robots: string, agent: string): Rule[] {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let current: { agents: string[]; rules: Rule[] } | null = null;
  let readingAgents = false;
  for (const raw of robots.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z-]+)\s*:\s*(.*?)\s*$/.exec(raw.replace(/#.*$/, ""));
    if (!m) continue;
    const [field, value] = [m[1]!.toLowerCase(), m[2]!];
    if (field === "user-agent") {
      if (!readingAgents || !current) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      readingAgents = true;
    } else if ((field === "allow" || field === "disallow") && current) {
      readingAgents = false;
      // "Disallow:" vazio libera tudo.
      if (value) current.rules.push({ allow: field === "allow", pattern: value });
    } else readingAgents = false;
  }
  const name = agent.toLowerCase();
  const own = groups.filter((g) => g.agents.some((a) => a !== "*" && name.startsWith(a)));
  return (own.length ? own : groups.filter((g) => g.agents.includes("*"))).flatMap((g) => g.rules);
}

function matches(pattern: string, path: string): boolean {
  const anchored = pattern.endsWith("$");
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split("*").map((p) => p.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${parts.join(".*")}${anchored ? "$" : ""}`).test(path);
}

/** O site permite que `agent` leia este caminho? Sem robots.txt, sim. A regra mais longa decide. */
export function robotsAllows(robots: string | null, path: string, agent: string): boolean {
  if (!robots) return true;
  const hits = rulesFor(robots, agent).filter((r) => matches(r.pattern, path));
  if (hits.length === 0) return true;
  const longest = Math.max(...hits.map((r) => r.pattern.length));
  return hits.some((r) => r.pattern.length === longest && r.allow);
}
