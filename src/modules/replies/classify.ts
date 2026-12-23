import { isValidDateParts } from "@/lib/dates";
import { zonedParts, zonedTimeToUtc } from "@/lib/timezone";
import { findDates, foldText } from "@/modules/events/dates-in-text";
import type { ReplyKind } from "./catalog";
import { withoutQuote } from "./message";

/**
 * O que uma mensagem de empresa diz, por regras em português, inglês, espanhol, francês, alemão e italiano.
 * São regras, e não IA: nenhum e-mail sai do Farol. O resultado é uma sugestão: quem confirma é a pessoa.
 */

const any = (...parts: string[]) => new RegExp(parts.join("|"));

/** O que só acontece "se o perfil for selecionado" não aconteceu. */
const CONDITION = new RegExp(
  "(?:\\bif\\b|\\bshould\\b|\\bcaso\\b|(?:^|[,;:(–-]\\s*)se\\b|\\bsi\\b|\\bfalls\\b|\\bsofern\\b|\\bsollten?\\b|\\bqualora\\b|\\bse (?:il|la|sarai|verrai|ritenuto)\\b)" +
    ".{0,110}?(?:selec|compativ|aderen|avanc|aprovad|escolhid|perfil|retorno|resposta|contato|profile|background|experience|qualif|skills|match|\\bfit\\b|shortlist|suitab|align|proceed|move forward|next step|" +
    "hear|encaj|seleccion|profil|retenu|passt|geeignet|idone|contatt)",
);
/** Promessa de contato: diz o que virá, não o que veio. */
const PROMISE = any(
  "(?:entraremos|entrara|entrarao|retornaremos|retornara) (?:em )?contato",
  "(?:entraremos|entrara|entrarao) em contato",
  "(?:we|team|recruiter|someone|manager)(?: will|'ll|’ll)(?: then| also)? (?:be in touch|be in contact|contact|reach out|get back|follow up)",
  "(?:nos|se) (?:pondremos|pondra|pondran) en contacto",
  "(?:nous|on) (?:vous )?(?:recontacterons|contacterons|reviendrons)",
  "(?:wir )?melden (?:wir )?uns",
  "(?:ti|la|vi) (?:contatteremo|ricontatteremo)",
);

const REJECTION = any(
  // Português
  "nao (?:iremos|vamos|poderemos|conseguiremos|sera possivel|foi possivel|pudemos)(?: \\S+){0,4} (?:seguir|avancar|prosseguir|dar (?:continuidade|sequencia|prosseguimento)|continuar)",
  "nao (?:seguiremos|avancaremos|prosseguiremos|continuaremos|daremos (?:continuidade|sequencia|prosseguimento)|seguira|avancara|prosseguira|avancou|prosseguiu|seguiu)",
  "nao (?:foi|fui|sera|esta entre|ficou entre|estara entre)(?: \\S+){0,3} (?:selecionad|aprovad|escolhid|classificad|contemplad)",
  "(?:decidimos|optamos|escolhemos|decidiu|optou|resolvemos)(?: por)?(?: \\S+){0,4} (?:seguir|avancar|prosseguir|continuar)(?: \\S+){0,4} (?:outr[oa]s?|candidat|perfis|pessoas)",
  "(?:optamos|decidimos|decidiu|optou) por (?:outr[oa]|um(?:a)? outr[oa])",
  "(?:vaga|posicao|oportunidade)(?: \\S+){0,4} (?:foi|esta|ja foi) (?:preenchida|encerrada|cancelada|congelada|fechada|suspensa)",
  "(?:sua participacao|sua candidatura|processo seletivo|processo)(?: \\S+){0,6} (?:foi|esta) (?:encerrad|cancelad|reprovad|recusad|finalizad|rejeitad)",
  "(?:sua participacao|sua jornada)(?: \\S+){0,5} chegou ao fim",
  // Inglês
  "(?:not|n't|n’t|unable to)(?: \\S+){0,3} (?:move|moving|proceed|proceeding|progress|progressing|go|going|continue|continuing|advance|advancing) (?:forward|ahead|further|with|your|you)",
  "(?:decided|chosen|elected|opted) (?:not to|to (?:\\S+ ){0,3}(?:move|proceed|go|continue|pursue|progress)(?: \\S+){0,4} (?:other|another|different|someone))",
  "(?:pursue|pursuing|selected|chosen|proceeding with|moving forward with) (?:other|another|different) (?:candidate|applicant)",
  "(?:not|n't|n’t) (?:been |be )?(?:selected|successful|chosen|shortlisted|a (?:good )?(?:fit|match) (?:for|at) this)",
  "(?:position|role|job|vacancy|opening|requisition)(?: \\S+){0,6} (?:has|have|had|is|was) (?:already |now |since )?(?:been )?(?:filled|closed|cancell?ed|put on hold|withdrawn)",
  "no longer (?:under consideration|being considered|considering|moving|in consideration)",
  "regret to inform",
  "unable to offer you (?!feedback|individual)",
  "(?:application|candidacy)(?: \\S+){0,3} (?:has been |was |is |been )(?:unsuccessful|rejected|declined)",
  // Espanhol
  "no (?:has|ha|fuiste|fue|sera|hemos)(?: \\S+){0,4} (?:seleccionad|elegid)",
  "no (?:continuaremos|continuara|seguiremos|avanzaremos|avanzara|podremos (?:continuar|seguir|avanzar))",
  "(?:hemos decidido|decidimos|optamos por)(?: \\S+){0,4} (?:continuar|avanzar|seguir)(?: \\S+){0,3} (?:otr|candidat)",
  "(?:vacante|posicion|puesto)(?: \\S+){0,4} (?:ha sido|fue|esta) (?:cubiert|cerrad|cancelad)",
  // Francês
  "(?:n['’]avons|n['’]a|ne sera|ne pouvons|ne pourrons|n['’]est)(?: \\S+){0,6} (?:pas|malheureusement)(?: \\S+){0,6} (?:retenu|suite|favorable|poursuivre)",
  "regret de (?:vous|t['’])",
  "pas (?:pu |ete )?(?:retenir|retenue?|donner (?:une )?suite)",
  // Alemão
  "(?:leider|bedauern)(?: \\S+){0,18} (?:nicht|absage|abzusagen|absagen|andere[nr]?|mitteilen)",
  "(?:fur|gegen) (?:eine[n]? )?andere[nr]? (?:bewerber|kandidat|person)",
  "nicht weiter (?:berucksichtigen|verfolgen|berucksichtigt)",
  // Italiano
  "non (?:procederemo|proseguiremo|possiamo (?:procedere|proseguire)|e stat[ao] selezionat|sei stat[ao] selezionat|e risultat)",
  "(?:abbiamo deciso|abbiamo scelto)(?: \\S+){0,4} (?:proseguire|procedere|andare avanti)(?: \\S+){0,3} altr",
);

/** "Aprovado para a próxima etapa" é andamento, não proposta. */
const NEXT_STAGE = /\b(?:etapa|fase|stage|round|step|phase|runde|schritt|step)\b/;
const OFFER = any(
  "(?:temos o prazer|e com (?:grande )?(?:prazer|alegria|satisfacao)|estamos felizes)(?: \\S+){0,8} (?:oferecer|oferta|aprovad|contratad|selecionad)",
  "(?:voce|vc) (?:foi|esta|e)(?: \\S+){0,2} (?:aprovad|contratad|escolhid)",
  "carta[- ]proposta|proposta (?:de (?:trabalho|emprego|contratacao|estagio)|formal|salarial)",
  "(?:documentos?|documentacao|processo|exame)(?: \\S+){0,3} (?:admissional|admissionais|de admissao|para (?:a )?(?:admissao|contratacao))",
  "(?:pleased|delighted|happy|excited|thrilled|like|glad)(?: \\S+){0,3} (?:to )?(?:offer you|extend (?:you )?an offer|make you an offer)",
  "\\b(?:job offer|offer letter|offer of employment|formal offer|employment offer|your offer)\\b",
  "(?:nos complace|nos alegra|queremos)(?: \\S+){0,3} (?:ofrecerte|ofrecerle|hacerte una oferta|hacerle una oferta)|carta oferta|oferta (?:laboral|formal|de contratacion)",
  "(?:plaisir|heureux|ravis)(?: \\S+){0,6} (?:proposer (?:le|ce|un) poste|embaucher)|promesse d['’]embauche",
  "(?:arbeitsvertrag|vertragsangebot|jobangebot|stelle anbieten|die stelle anzubieten)",
  "(?:lieti|felici)(?: \\S+){0,4} (?:offrirti|offrirle|assumer)|lettera di assunzione|proposta di assunzione",
);

const MEETING = "(?:entrevista|bate[- ]papo|conversa|videochamada|videoconferencia|reuniao|call|chat|interview|conversation|phone screen|screening|meeting|video call|llamada|entretien|echange|vorstellungsgesprach|kennenlerngesprach|gesprach|telefonat|colloquio|videochiamata)";
const INTERVIEW = any(
  `(?:convid|convite|invit|invita|einlad|einladen|convier)\\S*(?: \\S+){0,12} ${MEETING}`,
  `(?:agendar|agende|agendamos|marcar|marque|marcamos|agendada|marcada|schedule|scheduling|scheduled|book|arrange|set up|find a time|programar|coordinar|planifier|fixer|organiser|vereinbaren|fissare|programmare|organizzare)(?: \\S+){0,8} ${MEETING}`,
  `${MEETING}(?: \\S+){0,6} (?:agendada|marcada|confirmada|remarcada|reagendada|scheduled|confirmed|rescheduled|programada|planifie|bestatigt|fissat[ao]|confermat[ao])`,
  `(?:disponibilidade|horarios?|availability|available|disponibilidad|disponibilites|verfugbar|disponibilita)(?: \\S+){0,10} ${MEETING}`,
  `(?:sua|seu|your|tu|su|votre|ihr|la tua|il tuo) (?:proxima |upcoming |first |primeira |next )?(?:entrevista|interview|entretien|vorstellungsgesprach|colloquio)`,
  "gostar(?:ia|iamos) de (?:te |lhe |o |a )?(?:conhecer|conversar|entrevistar|falar)",
  "(?:like|love|want)(?: \\S+){0,2} to (?:interview|speak with|talk (?:to|with)|meet|chat with) you",
);
const INTERVIEW_SUBJECT = /\b(?:entrevista|interview|entretien|vorstellungsgesprach|colloquio)\b/;

const TEST = any(
  "(?:teste|testes|avaliacao|avaliacoes|desafio|prova|case|exercicio)s? (?:tecnic|pratic|online|de (?:logica|codigo|perfil|conhecimento|raciocinio|ingles|programacao|portugues|cultura)|comportamenta|cognitiv|escrit|on-line)",
  "(?:realizar|fazer|responder|concluir|completar|finalizar)(?: \\S+){0,4} (?:testes?|avaliacao|desafio|prova|questionario|mapeamento)",
  "(?:coding|technical|online|skills|take[- ]home|cognitive|programming|personality|aptitude|language|video) (?:test|challenge|assessment|assignment|exercise|task|exam)",
  "(?:complete|take|finish|submit)(?: \\S+){0,4} (?:assessment|test|challenge|questionnaire|assignment)",
  "(?:prueba|evaluacion|test) (?:tecnic|online|psicotecnic|de (?:nivel|codigo|conocimiento))",
  "test (?:technique|en ligne|de personnalite)|(?:online|technischer|technische)[- ]?(?:test|aufgabe|assessment)|(?:test|prova) (?:tecnic|online|attitudinal|logic)",
);

const INFO = any(
  "(?:envi(?:e|ar|em|asse)|mand(?:e|ar)|encaminh(?:e|ar)|inform(?:e|ar)|compartilh(?:e|ar)|precisamos|poderia|pode|confirm(?:e|ar))(?: \\S+){0,10} (?:documentos?|pretensao|salarial|portfolio|curriculo atualizado|informacoes|informacao|dados|disponibilidade|certificados?|referencias)",
  "(?:cadastro|candidatura|inscricao|perfil)(?: \\S+){0,3} (?:incomplet|pendente|nao (?:foi )?(?:concluid|finalizad))",
  "(?:conclua|complete|finalize|atualize) (?:o |a )?(?:seu|sua) (?:cadastro|candidatura|inscricao|perfil)",
  "(?:could|can|please|would|kindly|need)(?: \\S+){0,8} (?:send|provide|share|confirm|submit|let us know|tell us)(?: \\S+){0,10} (?:salary|availability|portfolio|resume|cv|documents?|information|details|references|notice period|authori[sz]ation|expectations|certificates?)",
  "(?:complete|finish|finali[sz]e) your (?:application|profile)|application is (?:incomplete|not complete)",
  "(?:podrias|puedes|podria|envianos|enviar|indicarnos|confirmarnos)(?: \\S+){0,8} (?:documentos?|pretensiones?|salarial|portfolio|informacion|disponibilidad|curriculum)",
  "(?:pourriez|merci de|veuillez)(?: \\S+){0,8} (?:documents?|pretentions|disponibilites|informations|cv|portfolio)",
  "(?:bitte|konnten sie)(?: \\S+){0,10} (?:unterlagen|gehaltsvorstellung|verfugbarkeit|informationen|lebenslauf|zeugnisse)",
  "(?:potresti|puoi|ti chiediamo|inviaci)(?: \\S+){0,8} (?:documenti|retribuzion|informazioni|disponibilita|curriculum|portfolio)",
);

const ADVANCED = any(
  "(?:avancou|avancar|avancando|passou|aprovad[oa]|selecionad[oa]|segue|seguir|seguira|classificad[oa]|convid\\S+)(?: \\S+){0,6} (?:proxim[oa]s?|segunda|nova|seguinte) (?:etapa|fase)",
  "(?:proxim[oa]|nova|seguinte) (?:etapa|fase)(?: \\S+){0,6} (?:do processo|esta disponivel|e|sera)",
  "(?:mov(?:e|ed|ing)|advanc(?:e|ed|ing)|progress(?:ed|ing)?|proceed(?:ing)?|selected|invited?)(?: \\S+){0,7} (?:next|second|following|final) (?:stage|round|step|phase)",
  "(?:pasad|avanzad|avanzar|seleccionad|pasas|pasar)\\S*(?: \\S+){0,5} (?:siguiente|proxima|segunda) (?:fase|etapa|ronda)",
  "(?:prochaine|seconde|suivante) etape|etape suivante|nachste[nr]? (?:runde|phase|schritt)|prossim[oa] (?:fase|step|passo)",
);

const RECEIVED = any(
  "(?:recebemos|recebido|recebida|confirmamos|registramos|recebimento)(?: \\S+){0,8} (?:candidatura|inscricao|curriculo|aplicacao|cadastro|interesse)",
  "(?:candidatura|inscricao|aplicacao|curriculo)(?: \\S+){0,10} (?:recebid|registrad|confirmad|realizad|enviad|concluid|efetuad)[oa]",
  "(?:obrigad[oa]|agradecemos|agradeco|gratos)(?: \\S+){0,8} (?:candidat|candidatura|interesse|inscri|participa|aplicar|tempo)",
  "(?:voce|vc) (?:se candidatou|se inscreveu|aplicou)",
  "(?:received|receipt of|receiving|got)(?: \\S+){0,6} (?:application|resume|cv|submission)",
  "application(?: \\S+){0,8} (?:received|submitted|been sent|was sent|successfully)",
  "(?:thank you|thanks|thank-you)(?: \\S+){0,4} (?:applying|application|interest|taking the time|submitting)",
  "you(?:'ve|’ve| have)?(?: successfully)? applied",
  "(?:recibimos|recibido|gracias por|agradecemos|confirmamos)(?: \\S+){0,8} (?:candidatura|postulacion|solicitud|interes|curriculum|inscripcion|postularte)",
  "(?:bien recu|merci|remercions|accusons reception)(?: \\S+){0,8} (?:candidature|interet)",
  "(?:eingang|erhalten|eingegangen|dank|danken)(?: \\S+){0,8} (?:bewerbung|interesse|unterlagen)|bewerbung(?: \\S+){0,6} (?:erhalten|eingegangen)",
  "(?:abbiamo ricevuto|ricevuto|grazie|ringraziamo)(?: \\S+){0,8} (?:candidatura|interesse|curriculum)|candidatura(?: \\S+){0,6} (?:ricevuta|inviata)",
);

const REVIEWING = any(
  "(?:esta|segue|continua|permanece|em)(?: \\S+){0,3} (?:em )?(?:analise|avaliacao|triagem)",
  "(?:estamos|vamos|iremos|ira|vai|sera)(?: \\S+){0,3} (?:analisa|avalia|revisa)",
  "(?:under|in) review|being (?:reviewed|considered)|(?:currently|now|still)(?: \\S+){0,2} review|(?:review|reviewing|consider)(?: \\S+){0,2} your (?:application|profile|resume|background)",
  "en (?:revision|proceso de seleccion|evaluacion)|(?:estamos|vamos a) (?:revisa|evalua)|en cours (?:d['’](?:examen|etude|analyse)|de traitement)|wird(?: \\S+){0,3} (?:gepruft|bearbeitet)|(?:prufen|sichten)(?: \\S+){0,4} (?:bewerbung|unterlagen)|in (?:fase di )?(?:valutazione|revisione)",
);

/** Do mais decisivo ao mais comum: um agradecimento pela candidatura abre qualquer tipo de resposta. */
const RULES: { kind: ReplyKind; test: (sentence: string, isSubject: boolean) => boolean }[] = [
  { kind: "rejection", test: (s) => REJECTION.test(s) },
  { kind: "offer", test: (s) => OFFER.test(s) && !NEXT_STAGE.test(s) && !PROMISE.test(s) },
  { kind: "interview", test: (s, subject) => (INTERVIEW.test(s) && !PROMISE.test(s)) || (subject && INTERVIEW_SUBJECT.test(s)) },
  { kind: "test", test: (s) => TEST.test(s) && !PROMISE.test(s) },
  { kind: "info_request", test: (s) => INFO.test(s) },
  { kind: "in_review", test: (s) => ADVANCED.test(s) && !PROMISE.test(s) },
  { kind: "received", test: (s) => RECEIVED.test(s) },
  { kind: "in_review", test: (s) => REVIEWING.test(s) },
];

/** Frases do texto, sem acento e em minúsculas. Uma quebra de linha sozinha é só a largura da mensagem. */
function sentences(text: string): string[] {
  return foldText(text)
    .split(/\n\s*\n|(?<=[.!?…])\s+|\s[•●▪]\s|\n\s*[-*•]\s/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 3);
}

export function classifyReply(subject: string, text: string): ReplyKind {
  const parts = [{ s: foldText(subject).replace(/^(?:(?:re|res|fw|fwd|enc|aw|wg|tr|rv)\s*:\s*)+/, "").trim(), subject: true }, ...sentences(withoutQuote(text)).map((s) => ({ s, subject: false }))];
  // Frase condicional não conta como fato, a não ser como confirmação de recebimento.
  const facts = parts.map((p) => ({ ...p, conditional: !p.subject && CONDITION.test(p.s) }));
  for (const { kind, test } of RULES) if (facts.some((f) => (!f.conditional || kind === "received") && test(f.s, f.subject))) return kind;
  return "other";
}

/** O processo da própria pessoa: a candidatura, a entrevista. */
const OWN_PROCESS =
  /\b(?:sua|tua|seu|tu|su|votre|ta|deine|ihre|tua|your) (?:candidatura|entrevista|curriculo|application|candidacy|interview|resume|cv|postulacion|candidature|entretien|bewerbung|colloquio)\b|\bprocesso (?:seletivo|de selecao)\b|\bproceso de seleccion\b|\bentrevista\b|\binterview\b|\bcandidatura\b|\b(?:applying|applied)\b|\bbewerbung\b|\bvorstellungsgesprach\b|\bpostulacion\b|\bentretien\b|\bcolloquio\b/;
/** Seleção de pessoal em geral. "Vagas limitadas" e afins, de propaganda, ficam de fora. */
const HIRING = new RegExp(
  `${OWN_PROCESS.source}|` +
    "\\bcandidat(?:uras|ar-se|ou-se|arse|arte)\\b|\\brecrutamento\\b|\\brecrutador(?:a|es)?\\b|\\bvaga (?:de|para|em)\\b|\\b(?:a|da|na|pela|esta|desta|nesta) vaga\\b|\\bbanco de talentos\\b|" +
    "\\b(?:the|job) application\\b|\\brecruit(?:er|ers|ing|ment)\\b|\\bhiring (?:team|manager|process)\\b|\\btalent acquisition\\b|\\b(?:job|open) (?:offer|opening|position)\\b|\\bvacante\\b|\\bcandidature\\b|\\brecrutement\\b|\\bselezione del personale\\b",
);
const mentions = (re: RegExp) => (subject: string, text: string) => re.test(foldText(`${subject}\n${withoutQuote(text)}`).replace(/\s+/g, " "));
export const aboutOwnProcess = mentions(OWN_PROCESS);
export const aboutHiring = mentions(HIRING);

// ───────────────────────────── Data da entrevista ─────────────────────────────

const ZONES: [RegExp, string][] = [
  [/^\(?(?:(?:no |pelo )?(?:horario|hora)(?: oficial| padrao)? de brasilia|brt\b|brasilia\b)/, "America/Sao_Paulo"],
  [/^\(?(?:est|edt|et|eastern)\b/, "America/New_York"],
  [/^\(?(?:cst|cdt|ct|central time)\b/, "America/Chicago"],
  [/^\(?(?:mst|mdt|mt|mountain time)\b/, "America/Denver"],
  [/^\(?(?:pst|pdt|pt|pacific)\b/, "America/Los_Angeles"],
  [/^\(?(?:cet|cest|mez|mesz)\b/, "Europe/Paris"],
  [/^\(?(?:bst|london time)\b/, "Europe/London"],
  [/^\(?(?:horario|hora) de lisboa/, "Europe/Lisbon"],
];
const UNIT = "(?:h|hs|hrs|horas?|uhr)\\b";
const CLOCK = "(\\d{1,2})(?:\\s?[h:]\\s?(\\d{2})(?!\\d))?";
const HALF = "(?:\\s?([ap])\\.?\\s?m\\b\\.?)?";
/** Um horário ou um intervalo: "14h30", "14:30", "2 pm", "das 14 às 15h", "2-3pm". */
const TIME = new RegExp(`(?<![\\d:/.,-])${CLOCK}(\\s?${UNIT})?${HALF}(?:\\s?(?:as|a|ate|e|to|until|bis|alle|-|–|—)\\s?${CLOCK}(\\s?${UNIT})?${HALF})?`, "g");
/** Quanto pode separar o horário da data: "15/01, quinta-feira, das 14h às 15h". */
const NEAR = 60;
const AHEAD_DAYS = 120;
/** "Responda até 15/01" é prazo, não é o dia da conversa. */
const DEADLINE = /\b(?:ate|prazo|until|by|before|deadline|antes d[eo]|hasta|bis|entro|avant)\W+(?:[\w-]+\W+){0,3}$/;

function timesIn(text: string, from: number, to: number): { minutes: number; end: number }[] {
  const out: { minutes: number; end: number }[] = [];
  for (const m of text.slice(from, to).matchAll(TIME)) {
    const [whole, h, min, unit, half, h2, min2, unit2, half2] = m;
    // Um número solto não é horário: precisa de "h", ":30" ou "pm", nele ou no fim do intervalo.
    if (!min && !unit && !half && !min2 && !unit2 && !half2) continue;
    let hour = Number(h);
    const later = half ?? half2;
    if (later && hour <= 12) {
      const [start, end] = [hour % 12, Number(h2 ?? hour) % 12];
      // Em "11-1pm", o começo ainda é de manhã.
      const afternoon = half ? half === "p" : later === "p" ? start <= end : start > end;
      hour = start + (afternoon ? 12 : 0);
    }
    const minute = Number(min ?? 0);
    if (hour < 24 && minute < 60) out.push({ minutes: hour * 60 + minute, end: from + m.index + whole.length });
  }
  return out;
}

function zoneAt(text: string, end: number): string | number | null {
  const rest = text.slice(end, end + 45).replace(/^[\s,-]+/, "");
  const fixed = /^\(?(?:gmt|utc)\s?([+-]\s?\d{1,2})?/.exec(rest);
  return fixed ? Number((fixed[1] ?? "0").replace(/\s/g, "")) : (ZONES.find(([re]) => re.test(rest))?.[1] ?? null);
}

/**
 * Data e hora da entrevista, quando o texto traz uma só, no futuro. Com várias opções, a escolha é da
 * pessoa; sem fuso escrito, vale o do perfil. É uma sugestão, que ela confere antes de marcar.
 */
export function interviewTime(subject: string, body: string, receivedAt: Date, timeZone: string): Date | null {
  const text = foldText(`${subject}\n${withoutQuote(body)}`).replace(/\s/g, " ");
  const count = (re: RegExp) => text.match(re)?.length ?? 0;
  const english = count(/\b(?:the|you|your|with|for|at)\b/g) > count(/\b(?:que|com|para|voce|con|una|der|und|avec|per|as)\b/g);
  const today = zonedParts(receivedAt, timeZone);
  const dates = findDates(text);
  const found = new Set<number>();
  for (const place of new Set(dates.map((d) => d.index))) {
    const here = dates.filter((d) => d.index === place);
    const [first] = here;
    const written = text.slice(place, place + first!.length);
    const others = here.filter((d) => d.day !== first!.day || d.month !== first!.month);
    // "15 a 17 de janeiro" é um período. "03/04/2027" pode ser março ou abril em inglês: na dúvida, nada.
    if (others.some((d) => d.month === first!.month)) continue;
    const swappable = /^[\d/.-]+$/.test(written) && !/^20\d\d/.test(written) && first!.day <= 12 && first!.day !== first!.month;
    if (english && swappable) return null;
    if (DEADLINE.test(text.slice(Math.max(0, place - 40), place))) continue;
    const end = place + first!.length;
    const time = timesIn(text, end, end + NEAR)[0] ?? timesIn(text, Math.max(0, place - 40), place).at(-1);
    if (!time) continue;
    const zone = zoneAt(text, time.end);
    for (const year of first!.year === null ? [today.year, today.year + 1] : [first!.year]) {
      if (!isValidDateParts(year, first!.month, first!.day)) continue;
      const at =
        typeof zone === "number"
          ? Date.UTC(year, first!.month - 1, first!.day, 0, time.minutes - zone * 60)
          : zonedTimeToUtc({ year, month: first!.month, day: first!.day }, time.minutes, zone ?? timeZone).getTime();
      if (at <= receivedAt.getTime() || at > receivedAt.getTime() + AHEAD_DAYS * 86_400_000) continue;
      found.add(at);
      break;
    }
  }
  return found.size === 1 ? new Date([...found][0]!) : null;
}

const CALL_LINK = /https:\/\/(?:meet\.google\.com|[\w.-]*zoom\.us|teams\.(?:microsoft|live)\.com|[\w.-]*webex\.com|whereby\.com|[\w.-]*gupy\.io)\/[^\s<>"')\]]+/i;
/** Link da chamada de vídeo, quando o texto traz. */
export const callLink = (text: string): string | null => CALL_LINK.exec(withoutQuote(text))?.[0].replace(/[.,;]+$/, "").slice(0, 300) ?? null;
