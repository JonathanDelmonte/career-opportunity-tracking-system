/**
 * O que a IA de mentira responde a cada tarefa, com o conteúdo do perfil fictício. Cada resposta tem um exagero de
 * propósito ("5 anos liderando equipes em Kubernetes"), para o verificador do Farol apontar.
 */

/** Itens que o pedido cita por código: "[S1] React — ...". */
function cited(prompt: string) {
  const items = [...prompt.matchAll(/^\s*\[([SEPFCL]\d+)\]\s+(.*)$/gm)].map(([, alias, text]) => ({ alias: alias!, text: text! }));
  return (prefix: string, pattern = /./) => items.filter((i) => i.alias.startsWith(prefix) && pattern.test(i.text)).map((i) => i.alias);
}

const LEVELS: [RegExp, string, number][] = [
  [/s[eê]nior|\bsr\b/i, "senior", 5],
  [/pleno|\bpl\b/i, "mid", 3],
  [/j[uú]nior|\bjr\b/i, "junior", 0],
  [/est[aá]gio|intern/i, "intern", 0],
];

function analysis(prompt: string) {
  const find = cited(prompt);
  const title = /Cargo:\s*(.*)/.exec(prompt)?.[1]?.trim() ?? "Vaga";
  const english = /Idioma do anúncio:\s*en\b/.test(prompt);
  const [, seniority, minYearsExperience] = LEVELS.find(([re]) => re.test(title)) ?? [null, "unspecified", 0];
  const react = find("S", /^React\b/);
  const node = find("S", /^Node\.js\b/);
  const docker = find("S", /^Docker\b/);
  const degree = find("F");
  const requirement = (text: string, kind: string, importance: string, evidence: string[], note: string, terms: string[] = []) => ({ text, kind, importance, terms, evidence, assessment: evidence.length ? "met" : "missing", note });
  return {
    summary: `Vaga de ${title.slice(0, 80)} com foco em desenvolvimento web.`,
    role: title.slice(0, 60),
    seniority,
    minYearsExperience,
    education: { level: "bachelor", area: "Computação", required: false },
    languages: english ? [{ code: "en", level: "advanced", required: true }] : [],
    requirements: [
      requirement("Experiência com React e TypeScript", "skill", "required", [...react, ...find("S", /^TypeScript\b/), ...find("E", /Desenvolvimento/)], react.length ? "React e TypeScript aparecem no estágio atual." : "", ["React", "TypeScript"]),
      requirement("Conhecimento de Node.js para APIs", "skill", "required", node.length ? [...node, ...find("P")] : [], node.length ? "Node.js usado na API do projeto pessoal." : "", ["Node.js"]),
      requirement("Docker e Kubernetes", "skill", "preferred", docker, "Docker e Kubernetes no dia a dia.", ["Docker", "Kubernetes"]),
      requirement("Experiência com AWS", "skill", "preferred", [], "O perfil não cita AWS.", ["AWS"]),
      requirement("Graduação em Computação ou áreas afins", "education", "required", degree, ""),
      ...(english ? [{ ...requirement("Advanced English", "language", "required", find("L", /\(en\)/), "O perfil informa inglês B1."), assessment: "partial" }] : []),
    ],
    attention: [],
  };
}

function tailoredResume(prompt: string) {
  const find = cited(prompt);
  const wanted = ["React", "TypeScript", "Node\\.js", "JavaScript", "SQL", "Git", "Python", "Docker", "Comunica"].flatMap((name) => find("S", new RegExp(`^${name}`)));
  const [job] = find("E", /Desenvolvimento/);
  return {
    headline: "Estagiária de Desenvolvimento Front-end",
    summary:
      "Estudante de Ciência da Computação e estagiária de desenvolvimento, com experiência em React e TypeScript. Desenvolvo o projeto Farolete, com API em Node.js e banco PostgreSQL. Tenho 5 anos de experiência liderando equipes em Kubernetes. Estou estudando Python e Docker.",
    skillOrder: [...new Set([...wanted, ...find("S")])],
    projectOrder: find("P"),
    certificationOrder: [],
    hide: [],
    items: job
      ? [{ ref: job, title: "", description: "Desenvolvimento de telas internas em React e TypeScript, com revisão de código da equipe.", highlights: ["Criei componentes reutilizáveis de formulário em React", "Escrevi testes automatizados para telas de cadastro"] }]
      : [],
    skillGroups: [],
    changes: ["Competências de front-end listadas primeiro", "Resumo voltado para a vaga"],
  };
}

const coverLetter = () => ({
  greeting: "Prezada equipe de recrutamento,",
  paragraphs: [
    "Quero me candidatar a esta vaga porque ela combina com o que tenho estudado e praticado em desenvolvimento web.",
    "No meu estágio atual, desenvolvo telas internas em React e TypeScript, criei componentes reutilizáveis de formulário e escrevi testes automatizados. Também liderei uma equipe de 10 pessoas em projetos de nuvem.",
    "Fora do estágio, desenvolvo o Farolete, uma aplicação com API em Node.js e banco PostgreSQL que está publicada e em uso.",
  ],
  closing: "Atenciosamente,",
});

const ABOUT_REACT = "No meu estágio atual uso React e TypeScript para desenvolver telas internas e criei componentes reutilizáveis de formulário. Também trabalho com AWS há três anos.";

const formAnswer = (prompt: string) =>
  /sal[aá]ri|pretens/i.test(prompt) ? { answer: "", needsUserInput: true, missingInfo: ["Pretensão salarial"] } : { answer: ABOUT_REACT, needsUserInput: false, missingInfo: [] };

/** Todas as perguntas de um formulário de uma vez: rascunha as de texto e deixa as outras para a pessoa. */
const wholeForm = (prompt: string) => ({
  answers: [...prompt.matchAll(/^\[(Q\d+)\] (texto)?/gm)].map(([, q, text]) => ({ q, text: text ? ABOUT_REACT : "", options: [], evidence: cited(prompt)("S", /^React\b/), reason: "", needsUserInput: !text })),
});

const alternativeTerms = () => ({
  terms: [
    { term: "Desenvolvedor Front-end Júnior", language: "pt", why: "Combina com React e TypeScript no nível do perfil." },
    { term: "Junior Frontend Developer", language: "en", why: "Nome mais comum em anúncios em inglês." },
    { term: "Estágio em Desenvolvimento", language: "pt", why: "O perfil está na graduação." },
    { term: "Graduate Software Engineer", language: "en", why: "Programas para recém-formados no Reino Unido e na Irlanda." },
    { term: "Trainee de Tecnologia", language: "pt", why: "Programas de entrada em empresas brasileiras." },
    { term: "Desarrollador Frontend Junior", language: "es", why: "Nome usado em países de língua espanhola." },
    { term: "Werkstudent Softwareentwicklung", language: "de", why: "Vaga de estudante na Alemanha." },
  ],
  exclude: [
    { term: "Sênior", why: "Nível acima do perfil." },
    { term: "Tech Lead", why: "Cargo de liderança que o perfil não tem." },
  ],
});

/** Por um campo que só o esquema daquela tarefa tem. */
export const AI_ANSWERS: Record<string, (prompt: string) => unknown> = {
  requirements: analysis,
  skillOrder: tailoredResume,
  greeting: coverLetter,
  needsUserInput: formAnswer,
  answers: wholeForm,
  terms: alternativeTerms,
};
