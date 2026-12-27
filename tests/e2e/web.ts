import { readFileSync } from "node:fs";

/**
 * A internet dos testes de tela: o que cada site que o Farol lê responderia, com respostas gravadas (tests/fixtures)
 * ou vagas inventadas, e com as datas trazidas para perto de hoje. Um site que não está aqui faz o roteiro falhar.
 */

const DAY = 86_400_000;
const fixture = (name: string) => readFileSync(new URL(`../fixtures/${name}`, import.meta.url), "utf8");
const plus = (day: string, days: number) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);

/**
 * Deixa as datas de uma resposta gravada à mesma distância de hoje que tinham no dia da gravação. Com `weeks`,
 * anda em semanas inteiras, para o dia da semana de quem se repete continuar o mesmo.
 */
function bringDates(text: string, recordedOn: string, { weeks = false } = {}): string {
  const passed = Math.max(0, Math.floor((Date.now() - Date.parse(recordedOn)) / DAY));
  const days = weeks ? Math.ceil(passed / 7) * 7 : passed;
  return text
    .replace(/(?<!\d)20\d\d-\d\d-\d\d(?!\d)/g, (day) => plus(day, days))
    .replace(/(?<!\d)(20\d\d)(\d\d)(\d\d)(?=T\d{6}|[\r\n])/g, (_, y, m, d) => plus(`${y}-${m}-${d}`, days).replaceAll("-", ""))
    .replace(/(?<!\d)(\d\d)\/(\d\d)\/(20\d\d)(?!\d)/g, (_, m, d, y) => plus(`${y}-${m}-${d}`, days).replace(/(\d+)-(\d+)-(\d+)/, "$2/$3/$1"))
    .replace(/(?<!\d)1[5-9]\d{11}(?!\d)/g, (ms) => String(Number(ms) + days * DAY));
}

const slug = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
const capital = (s: string) => s.replace(/^./, (first) => first.toUpperCase());
const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);
const seconds = (d: Date) => Math.floor(d.getTime() / 1000);

/** Himalayas e Jobicy respondem a uma consulta: as vagas levam as palavras dela no título. */
const himalayas = (words: string) => ({
  jobs: [["Brazil"], [], ["Portugal"]].map((locationRestrictions, i) => {
    const link = `https://himalayas.app/companies/exemplo/jobs/${slug(words)}-${i}`;
    return {
      title: `${capital(words)} (gravada ${i + 1})`,
      companyName: `Exemplo ${i + 1}`,
      employmentType: /est[aá]gio|intern/i.test(words) ? "Intern" : "Full Time",
      locationRestrictions,
      categories: [],
      parentCategories: [],
      description: "<p>Vaga fictícia dos testes de tela.</p>",
      pubDate: seconds(hoursAgo(i + 1)),
      expiryDate: seconds(hoursAgo(-20 * 24)),
      applicationLink: link,
      guid: link,
    };
  }),
});
const jobicy = (tag: string) => ({
  jobs: [
    {
      id: 900_000 + ([...tag].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 90_000, 7)),
      url: `https://jobicy.com/jobs/${slug(tag)}-gravada`,
      jobTitle: `${capital(tag)} (gravada Jobicy)`,
      companyName: "Exemplo J",
      jobIndustry: [],
      jobType: ["Full-Time"],
      jobGeo: "Anywhere",
      jobLevel: "Any",
      jobExcerpt: "Vaga fictícia.",
      jobDescription: "<p>Vaga fictícia dos testes de tela.</p>",
      pubDate: hoursAgo(2).toISOString(),
    },
  ],
});

/** Listas inteiras, iguais para todos. */
const REMOTIVE: [string, string, string, string, string][] = [
  ["Junior Frontend Developer", "Exemplo Remoto", "Brazil, Argentina", "full_time", "Build web pages with React and TypeScript together with a small team."],
  ["Senior Backend Developer", "Fictional Cloud", "USA", "full_time", "Lead our Node.js services. Five years of experience required."],
  ["Customer Support Agent", "Sample Help", "Worldwide", "part_time", "Answer customers by chat."],
  ["Data Science Intern", "Exemplo Dados", "Worldwide", "internship", "Learn to build reports with Python and SQL next to the data team."],
];
const remotive = () => ({
  jobs: REMOTIVE.map(([title, company_name, candidate_required_location, job_type, text], i) => ({
    id: 700_001 + i,
    url: `https://remotive.com/remote-jobs/exemplo/${slug(title)}-${700_001 + i}`,
    title,
    company_name,
    category: "Software Development",
    tags: [],
    job_type,
    publication_date: hoursAgo(26 + i).toISOString().slice(0, 19),
    candidate_required_location,
    salary: "",
    description: `<p>${text}</p>`,
  })),
});
const remoteok = () => [
  { legal: "Termos de uso." },
  { id: "1100001", position: "Office Coordinator", company: "Sample Office", location: "Worldwide", url: "https://remoteok.com/remote-jobs/1100001", date: hoursAgo(30).toISOString(), tags: [], description: "<p>Fictional job for tests: keep the calendars and the invoices in order.</p>" },
];
const ARBEITNOW: [string, string, boolean, string][] = [
  ["Junior Web Developer", "Beispiel GmbH", true, "Berlin"],
  ["Softwareentwickler (m/w/d)", "Muster AG", false, "Hamburg"],
];
const arbeitnow = () => ({
  data: ARBEITNOW.map(([title, company_name, remote, location], i) => ({
    slug: `${slug(title)}-${i}`,
    company_name,
    title,
    description: "<p>Fiktive Stelle für Tests, mit React und TypeScript.</p>",
    remote,
    url: `https://www.arbeitnow.com/jobs/companies/exemplo/${slug(title)}-${i}`,
    tags: [],
    job_types: [],
    location,
    created_at: seconds(hoursAgo(5 + i)),
  })),
  links: {},
});

const IEL: Record<string, () => string> = {
  "/robots.txt": () => "User-agent: *\nDisallow: /api/",
  "/sitemap.xml": () => "<loc>https://carreiras.iel.org.br/ES/vaga/estagio/101/vaga</loc>",
  "/ES": () => bringDates(fixture("sources/iel-es.html"), "2026-12-26"),
};

const lines = (ics: string) => ics.replace(/\r?\n/g, "\r\n");
const calendar = (name: string) => lines(bringDates(fixture(`events/${name}`), "2026-12-22", { weeks: true }));
const EMPTY_CALENDAR = lines("BEGIN:VCALENDAR\nVERSION:2.0\nPRODID:-//Exemplo//PT\nEND:VCALENDAR\n");

/** confs.tech tem um arquivo por ano e assunto; a gravação é de 2026. */
function githubFile(path: string): string | null {
  const year = new Date().getUTCFullYear();
  if (path.startsWith("/agenda-tech-brasil/")) return fixture("events/agenda-tech.json").replace(/("ano": )(\d+)/g, (_, key: string, y: string) => key + (Number(y) - 2026 + year));
  const [, fileYear, topic] = /^\/tech-conferences\/.*\/(\d{4})\/([\w-]+)\.json$/.exec(path) ?? [];
  const files = JSON.parse(bringDates(fixture("events/confstech.json"), "2026-12-22")) as { year: number; topic: string; entries: unknown[] }[];
  const file = files.find((f) => f.topic === topic && f.year - 2026 === Number(fileYear) - year);
  return file ? JSON.stringify(file.entries) : null;
}

/** Endereço → conteúdo; nulo é "não encontrado". Texto sai como página ou calendário; o resto, como JSON. */
const SITES: Record<string, (url: URL) => unknown> = {
  "example.org": () => '<!doctype html><html lang="en"><head><title>Example Domain</title></head><body><h1>Example Domain</h1><p>This domain is for use in illustrative examples in documents.</p></body></html>',
  "calendar.example.org": () => calendar("google-agenda.ics"),
  // Vagas
  "himalayas.app": (u) => ((u.searchParams.get("page") ?? "1") === "1" ? himalayas(u.searchParams.get("q") || "vaga") : { jobs: [] }),
  "jobicy.com": (u) => jobicy(u.searchParams.get("tag") || "vaga"),
  "remotive.com": remotive,
  "www.arbeitnow.com": arbeitnow,
  "remoteok.com": remoteok,
  "api.github.com": () => [],
  "jobsearch.api.jobtechdev.se": () => ({ total: { value: 0 }, hits: [] }),
  "careers.un.org": (u) => (u.pathname === "/jobfeed" ? bringDates(fixture("sources/un.xml"), "2026-12-26") : null),
  "carreiras.iel.org.br": (u) => IEL[u.pathname]?.() ?? null,
  // Eventos
  "raw.githubusercontent.com": (u) => githubFile(u.pathname),
  "developers.events": () => bringDates(fixture("events/developers-events.json"), "2026-12-22"),
  "public.opendatasoft.com": () => ({ total_count: 0, results: [] }),
  "api2.luma.com": () => EMPTY_CALENDAR,
  "www.meetup.com": (u) => (u.pathname === "/grupo-exemplo/events/ical/" ? calendar("meetup-grupo.ics") : null),
};

const TYPES: [RegExp, string][] = [
  [/^BEGIN:VCALENDAR/, "text/calendar; charset=utf-8"],
  [/^\s*[[{]/, "application/json"],
  [/^<\?xml/, "application/rss+xml; charset=utf-8"],
];

export interface Page {
  body?: string;
  status?: number;
  /** Leva a outro endereço. */
  to?: string;
}

/** Uma internet nova: as páginas de `pages` (endereço → conteúdo) valem antes das gravadas. */
export function recordedWeb(pages = new Map<string, Page>()) {
  return {
    pages,
    /** Nulo quando ninguém gravou nada desse site. */
    answer(url: URL): Response | null {
      const own = pages.get(url.href);
      if (own?.to) return new Response(null, { status: 302, headers: { location: own.to } });
      const known = SITES[url.hostname];
      const content = own ? (own.body ?? "") : known?.(url);
      // Quase todo site não tem robots.txt, e isso não é falta de gravação.
      if (content === undefined && url.pathname !== "/robots.txt") return null;
      if (content === undefined || content === null) return new Response("não encontrado", { status: 404 });
      if (typeof content !== "string") return Response.json(content);
      return new Response(content, { status: own?.status ?? 200, headers: { "content-type": TYPES.find(([start]) => start.test(content))?.[1] ?? "text/html; charset=utf-8" } });
    },
  };
}
