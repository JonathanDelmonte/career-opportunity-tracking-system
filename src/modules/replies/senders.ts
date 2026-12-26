/**
 * De quem é um domínio: da empresa, de um sistema de recrutamento, de um site de vagas ou de um provedor de
 * e-mail comum. Nos sistemas e nos sites, a mensagem é da empresa, mas o domínio não prova qual delas.
 */

const SECOND_LEVEL = new Set("com co org net gov edu ac or ne go gob gouv ind art blog eco emp inf jor tur srv adv eng med tec app dev".split(" "));

/** "mail.rh.acme.com.br" → "acme.com.br". */
export function rootDomain(host: string): string {
  const labels = host.toLowerCase().replace(/\.$/, "").split(".");
  const three = labels.length >= 3 && labels.at(-1)!.length === 2 && SECOND_LEVEL.has(labels.at(-2)!);
  return labels.slice(three ? -3 : -2).join(".");
}

/** Sistemas de recrutamento, com a chave da plataforma da candidatura quando é a mesma. */
const SYSTEMS: Record<string, readonly string[]> = {
  greenhouse: ["greenhouse.io", "greenhouse-mail.io"],
  lever: ["lever.co"],
  ashby: ["ashbyhq.com"],
  smartrecruiters: ["smartrecruiters.com"],
  workable: ["workable.com", "workablemail.com"],
  recruitee: ["recruitee.com"],
  personio: ["personio.com", "personio.de"],
  gupy: ["gupy.io", "gupy.com.br"],
  workday: ["myworkday.com", "myworkdayjobs.com", "myworkdaysite.com"],
  other: [
    "teamtailor.com", "teamtailor-mail.com", "bamboohr.com", "jobvite.com", "icims.com", "taleo.net", "successfactors.com", "successfactors.eu", "breezy.hr", "applytojob.com",
    "jazz.co", "pinpointhq.com", "join.com", "inhire.app", "quickin.io", "abler.com.br", "enlizt.me", "kenoby.com", "solides.com.br", "solides.jobs", "recrutei.com.br", "pandape.com.br",
    "jobconvo.com", "99jobs.com", "hackerrank.com", "codility.com", "testgorilla.com", "hirevue.com",
  ],
};

/** Sites de vagas: também mandam alertas e propaganda, então só valem com um texto de candidatura reconhecido. */
const BOARDS: Record<string, readonly string[]> = {
  linkedin: ["linkedin.com"],
  indeed: ["indeed.com", "indeedemail.com"],
  glassdoor: ["glassdoor.com", "glassdoor.com.br"],
  iel: ["iel.org.br", "ielpr.com.br"],
  un: ["un.org"],
  other: ["catho.com.br", "infojobs.com.br", "vagas.com.br", "trampos.co", "programathor.com.br", "welcometothejungle.com", "bne.com.br"],
};

const PERSONAL = new Set(
  ("gmail.com googlemail.com outlook.com outlook.com.br hotmail.com hotmail.com.br live.com msn.com yahoo.com yahoo.com.br ymail.com icloud.com me.com mac.com aol.com proton.me " +
    "protonmail.com gmx.com gmx.de gmx.net web.de uol.com.br bol.com.br terra.com.br ig.com.br globo.com globomail.com r7.com zoho.com mail.com libero.it orange.fr free.fr").split(" "),
);

/** Endereços que hospedam páginas de vagas de muitas empresas: não dizem quem é a empresa. */
const SHARED = new Set(
  ("github.com github.io gitlab.io notion.site notion.so google.com forms.gle bit.ly linktr.ee typeform.com wixsite.com wordpress.com blogspot.com medium.com vercel.app netlify.app " +
    "remotive.com remoteok.com jobicy.com himalayas.app arbeitnow.com themuse.com adzuna.com adzuna.com.br jooble.org weworkremotely.com wellfound.com angel.co jobtechdev.se arbetsformedlingen.se " +
    "ycombinator.com stackoverflow.com facebook.com instagram.com whatsapp.com t.me telegram.org").split(" "),
);

const index = (groups: Record<string, readonly string[]>) => new Map(Object.entries(groups).flatMap(([key, domains]) => domains.map((d) => [d, key] as const)));
const SYSTEM_OF = index(SYSTEMS);
const BOARD_OF = index(BOARDS);

export interface SenderSite {
  kind: "system" | "board" | "personal" | "own";
  /** Plataforma da candidatura a que o domínio corresponde ("greenhouse"). */
  platform: string | null;
}

export function siteOf(domain: string): SenderSite {
  const root = rootDomain(domain);
  const system = SYSTEM_OF.get(root);
  if (system) return { kind: "system", platform: system === "other" ? null : system };
  const board = BOARD_OF.get(root);
  if (board) return { kind: "board", platform: board === "other" ? null : board };
  return { kind: PERSONAL.has(root) ? "personal" : "own", platform: null };
}

/** Domínio próprio de uma empresa: nulo quando o endereço é de um serviço que várias usam. */
export function companyDomain(host: string | null | undefined): string | null {
  if (!host || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(host)) return null;
  const root = rootDomain(host);
  return siteOf(root).kind === "own" && !SHARED.has(root) ? root : null;
}

/** Alertas de vagas não são resposta, mesmo citando a empresa e o cargo. */
export const isAlertSender = (address: string) => /^(?:job-?alerts?|jobs?-listings?|alertas?|alert|newsletter|news|marketing|ofertas?|messages-noreply|updates-noreply|invitations|inmail)[-_.+@]/i.test(address) || /(?:newsletter|marketing)@/i.test(address);

/** Remetentes dos sistemas e dos sites, para a busca na caixa de e-mail. */
export const RECRUITING_DOMAINS: readonly string[] = [...SYSTEM_OF.keys(), ...BOARD_OF.keys()];
