import { occupationFromTitle } from "@/modules/market/occupations";
import { UNKNOWN_AREA, type Area } from "./areas";
import { normalizeText } from "./text";

/**
 * Área profissional de uma vaga pelo título e, se ele não disser, pelas etiquetas da fonte. Os títulos vêm em
 * vários idiomas, e os alemães juntam palavras ("Vertriebsmitarbeiter"): por isso há radicais além de palavras.
 * As profissões de tecnologia já têm um reconhecedor próprio, da inteligência de mercado.
 */

const OCCUPATION_AREAS: Record<string, Area> = {
  "desenvolvimento-de-software": "SOFTWARE",
  "desenvolvimento-web": "SOFTWARE",
  "qualidade-de-software": "SOFTWARE",
  "analise-de-sistemas": "SOFTWARE",
  "gestao-de-ti": "SOFTWARE",
  "ciencia-de-dados": "DATA",
  "analise-de-dados": "DATA",
  "engenharia-de-dados": "DATA",
  "infraestrutura-e-nuvem": "IT",
  "seguranca-da-informacao": "IT",
  "suporte-tecnico": "IT",
  "design-digital": "DESIGN",
  "gestao-de-projetos-de-ti": "PRODUCT",
};

const rule = (area: Area, words: string): [Area, RegExp] => [area, new RegExp(`\\b(${words.trim().replace(/\s*\n\s*/g, "|")})\\b`)];

/** Vale a primeira que servir: o que diz a função ("recruiter", "sales") vem antes do que só diz o assunto. */
const RULES: [Area, RegExp][] = [
  rule("EDUCATION", "post ?doc\\w*|phd|doctorant\\w*|lab technicians?|laborant\\w*|(auxiliar|assistente) de (sala|classe|creche)"),
  rule("ENGINEERING", "operador\\w* de (maquinas?|empacotadora|producao|extrusora|injetora)|(engenh\\w*|tecnic\\w*) (de |em )?quimica"),
  // Os estágios dos tribunais levam o nome da unidade ("Gabinete da 2ª Vara Cível e da Fazenda Pública").
  rule("LEGAL", "varas? (unica|civel|civeis|crimina(l|is)|federa(l|is)|regiona(l|is)|especializada|empresarial|(da|de|do|das) (auditoria|execu\\w*|familia|fazenda|infancia|orfaos|recuperacao|registros|trabalho|violencia))|juizados?|comarcas?|turmas? recursa(l|is)|(diretoria|secretaria) do foro|gab(inete)?( d[oea])? des(embargador\\w*)?|desembargador\\w*|nucleo de justica|precatorios?|tribunal pleno"),
  rule("SOFTWARE", "(software|system|it) ?archite[ck]t\\w*|(platform|technical|enterprise|integration|observability|application|interface|partner) architect|rpa|low code"),
  rule(
    "HR",
    `(?<!roster )recruit(?!ment for )\\w*|recrut\\w*|reclut\\w*|rekrut\\w*|sourcer|talent (acquisition|partner|management|manager|lead|specialist)
    human (resources?|capital)|recursos humanos|ressources humaines|risorse umane|hr|hrbp|rh|departamento pessoal|career (coach|advisor)
    people (partner|operations|ops|business partner|experience|lead|manager|generalist|specialist|analytics|culture|organi[sz]ation)|head of people|learning (and )?development|employer branding
    personal(referent|leit|entwickl|berat|disponent|sachbearbeit|gewinnung|abteilung|management|wesen)\\w*|leit\\w* personal|personeels\\w*`,
  ),
  rule(
    "LEGAL",
    `legal|lawyer|attorney|counsel|paralegal|litigation|compliance|regulatory|privacy|data protection|datenschutz\\w*|patent\\w*|contracts? manager|contractmanag\\w*
    \\w*jurist\\w*|juridi\\w*|giuridic\\w*|rechts\\w*|rechten|\\w*anwalt\\w*|\\w*anwalt|notar\\w*|advogad\\w*|abogad\\w*|avvocat\\w*|avocat\\w*|advocaat|advokat\\w*|direito`,
  ),
  rule(
    "SUPPORT",
    `(customer|client) (success|support|services?|care|experience|operations)|cx|call ?center|contact center|telemarketing|support (agent|representative|associate|advisor|executive|team)
    kunden(service|support|betreu|dienst|berat)\\w*|klantenservice|kundtjanst\\w*|(service|relation|conseill\\w*) clients?\\w*|servizio clienti|atencion al cliente
    \\w*atendimento|atendentes?|suporte ao? clientes?|(sucesso|relacionamento)( d[oe]| com o?)? clientes?|sac`,
  ),
  rule(
    "SALES",
    `sales|pre ?sales|account (executive|manager|director|management|development)|accountmanager|key account\\w*|client (director|partner|executive)|bdr|sdr
    business (development|developer)|partnerships?|partner (manager|sales|development)|renewals?|revenue|gtm|go to market|new logo|commercial\\w*|commerciale
    vendas|vendedor\\w*|comercial|corretor\\w*|imobiliari\\w*|real estate|immobilien\\w*|executiv[oa] de (contas|vendas)|gerente de contas|ventas|\\w*vertrieb\\w*|\\w*verkauf\\w*|aussendienst\\w*|verkoop\\w*|commercieel\\w*|saljare|forsaljning\\w*`,
  ),
  rule(
    "MARKETING",
    `\\w*marketing\\w*|seo|sem|ppc|paid (media|social|search|ads)|social media|midias? socia(l|is)|content|conteudo|contenido|copywrit\\w*|writer|redator\\w*|redact(eur|rice|or)\\w*|redakt\\w*|redacao
    brand|branding|(?<!optical |quantum )communications?|comunica[cz]\\w*|kommunikation\\w*|communicatie\\w*|pr|public (relations|information)|relacoes publicas|presse\\w*|press officer|j[eo]rnalis\\w*|journalis\\w*|periodista
    growth|influencer|community manager|market research\\w*|advertising|publicidade|publicitari\\w*|e ?commerce|event\\w*|crm manager`,
  ),
  rule(
    "PRODUCT",
    `product (manager|owner|lead|management|director|operations|ops|specialist)|head of product|produkt(manage|owner|leit|verantwort)\\w*|productmanager|(gerente|analista|assistente) de produtos?|chef de produit
    (project|program|programme) (manager|lead|leader|management|coordinator|director|officer|assistant)|\\w*projekt(manage|leit|koordinat|assist|mitarbeit)\\w*|project(manager|leider)|projektledare
    (chef\\w*|charg\\w*|chefe|gerente|analista|coordenador\\w*|assistente|lider|gestor\\w*|jefe|jefa) de pro[jy]e[ct]+[os]*|pmo|scrum master|agile coach`,
  ),
  rule(
    "HEALTH",
    `nurs(e|es|ing)|pflege(fach|helf|kraft|dienst|assist|leit|personal)\\w*|(in der|fur die) pflege|\\w*(alten|kranken)pfleg\\w*|physician|doctor|\\w*arzt\\w*|medical|medicos?|medicas?|medecin|medizin\\w*|clinic\\w*|klinisch\\w*|pharma\\w*|farmac\\w*|apothek\\w*
    \\w*therapist\\w*|\\w*therapeut\\w*|\\w*terapeut\\w*|psycholog\\w*|psicolog\\w*|dentist\\w*|dental|zahn\\w*|odontolog\\w*|care ?giver|carer|care (assistant|worker|manager)|cuidador\\w*
    \\w*terapia\\w*|fonoaudiolog\\w*|enferm\\w*|infermier\\w*|infirmier\\w*|verpleeg\\w*|\\w*zorg\\w*|sjukskoterska|underskoterska|lakare|nutricionista|nutricao|nutritionist|veterin\\w*|radiolog\\w*|biomedic\\w*|healthcare|saude|assistente social|servico social|social worker|sozialarbeit\\w*`,
  ),
  rule(
    "FINANCE",
    `payroll|folha de pagamento|lohn\\w*|accountants?|accounting|accounts (payable|receivable)|cfo|financ\\w*|\\w*finanz\\w*|controll(er|ing)\\w*|controladoria|audit\\w*|tax|steuer\\w*|fiscal|treasur\\w*|tesouraria|credit\\w*|cobranca
    economia|economistas?|economist|economic affairs|ciencias economicas|\\w*buchhalt\\w*|boekhoud\\w*|debiteuren\\w*|comptab\\w*|contab\\w*|contador\\w*|ragionier\\w*|bookkeep\\w*|fp a|investment\\w*|investimentos?|investor|bank\\w*|bancari\\w*|trader|trading|actuar\\w*|billing|faturamento
    insurance|\\w*versicherung\\w*|(?<!quality )assurances?(?! qualite)|seguros|claims|underwrit\\w*|risk|riscos?|loans?|lending|mortgage|m a (manager|analyst|associate)|pricing`,
  ),
  rule("ENGINEERING", "(mechanical|electrical|hardware|structural|industrial) design\\w*|design (and release )?engineer\\w*"),
  rule(
    "DESIGN",
    `\\w*designer\\w*|design|\\w*gestalter\\w*|grafik\\w*|graphic\\w*|graphiste|grafisch\\w*|illustrat\\w*|ilustrador\\w*|animat(or|ion)|animador\\w*|motion|multimedia|video\\w*|filmmaker|\\w*fotograf\\w*|photograph\\w*
    art director|diretor\\w* de arte|creative|criativ\\w*|kreativ\\w*|artist|artista|ux|ui`,
  ),
  rule(
    "SERVICES",
    `retail\\w*|store (manager|associate|assistant|lead)|filial\\w*|filiaal\\w*|einzelhandel\\w*|kassier\\w*|cashier|caixa|balconista|repositor\\w*|lojas?|supermercado|tienda|dependient[ea]|commess[oa]|boutique|magasin|conseill\\w* de vente
    cook|koch|kochin|sous chef|chef de (partie|cuisine)|cozinheir\\w*|cociner[oa]|cuisinier\\w*|cozinha|barista|bartender|barkeeper|waiter|waitress|kellner\\w*|garcom|garconete|camarer[oa]|serveu(r|se)|servicekraft
    restaurant\\w*|gastronom\\w*|hotel\\w*|hospitality|housekeep\\w*|camareira|reinigung\\w*|clean(er|ing)|limpeza|servicos gerais|zelador\\w*|travel|viage(m|ns)|turismo|touris\\w*|security (guard|officer)|vigilante|porteir[oa]
    beauty|friseur\\w*|cabeleireir\\w*|manicure|estetic\\w*|kosmetik\\w*|fitness|personal trainer|nanny|baba|jardineir\\w*`,
  ),
  rule(
    "LOGISTICS",
    `logisti\\w*|\\w*logistik\\w*|warehous\\w*|lager\\w*|magazijn\\w*|almoxarif\\w*|estoque|estoquista|supply( chain)?|procurement|purchas\\w*|buyer|\\w*einkauf\\w*|einkaufer\\w*|acheteu\\w*|achats|compras|comprador\\w*|inkoop\\w*
    driver|\\w*fahrer\\w*|motorista|chauffeur\\w*|entregador\\w*|courier|dispatch\\w*|disponent\\w*|\\w*spedition\\w*|freight|cargo|shipping|transport\\w*|fleet|frota|forklift|empilhadeira|picker|kommissionier\\w*|conferente|comercio exterior|comex|customs|station manage\\w*`,
  ),
  rule("AGRO", "agro\\w*|agricol\\w*|agricult\\w*|landwirt\\w*|fazenda(?! (publica|estadual|nacional))|tratorista|zootecni\\w*|pecuari\\w*|florest\\w*|forestry|environmental|ambiental|meio ambiente|umwelt\\w*|sustentabilidade|sustainability|geolog\\w*"),
  rule(
    "EDUCATION",
    `teach(er|ing)|tutor\\w*|\\w*lehrer\\w*|lehrkraft\\w*|erzieher\\w*|\\w*p[ae]dagog\\w*|profess?or\\w*|docent\\w*|dozent\\w*|enseignant\\w*|insegnante|lecturer|instructor|instrutor\\w*|trainer\\w*|ausbilder\\w*
    educa[ct]\\w*|curriculum|instructional|research\\w*|pesquisador\\w*|pesquisa|\\w*forsch\\w*|chercheu\\w*|post ?doc\\w*|doctorant\\w*|phd|wissenschaft\\w*|scientist|cientista|scientific|biolog\\w*|chemist|chemiker\\w*|quimic[oa]|laborat\\w*|laborant\\w*|lab|bibliotec\\w*`,
  ),
  rule(
    "ENGINEERING",
    `mechani\\w*|\\w*mechaniker\\w*|mecanic\\w*|mecatron\\w*|mechatron\\w*|electri\\w*|\\w*elektr\\w*|eletric\\w*|\\w*eletron\\w*|eletrotecn\\w*|manufactur\\w*|\\w*produktion\\w*|production|producao|industri\\w*|fabrica
    maintenance|manutencao|instandhalt\\w*|wartung\\w*|technicians?|\\w*techniker\\w*|technicien\\w*|\\w*monteur\\w*|montage\\w*|montador\\w*|bau\\w*|(hoch|tief)bau\\w*|bouwkunde|construction|construcao|edificac\\w*|obras?|pedreiro
    process engineer|field service|\\w*ingenieur\\w*|ingenier\\w*|ingegner\\w*|engenh\\w*|\\w*architekt\\w*|arquitet\\w*|konstrukteur\\w*|cad|cnc|weld\\w*|schweiss\\w*|solda(dor\\w*|gem)?|refrigeracao|hvac|automacao|automation|automatisier\\w*|plc|scada
    aerospace|aircraft|propulsion|automotive|\\w*fertigung\\w*|schlosser\\w*|quality|qualitat\\w*|qualidade|seguranca do trabalho|energy|energie\\w*|energia|solar|photovolta\\w*|commissioning|facilit(y|ies)|hausmeister`,
  ),
  rule(
    "MANAGEMENT",
    `administra\\w*|adm|assistent\\w*|assistant\\w*|asistente|secretar\\w*|sekret\\w*|office|escritorio|\\w*buro\\w*|recep[ct]ion\\w*|recepcao|empfang\\w*|sachbearbeit\\w*|verwaltung\\w*|data entry|digitador\\w*
    operations|operacoes|betriebsleit\\w*|strateg\\w*|estrateg\\w*|(general|country|business) manager|managing director|geschaftsfuhr\\w*
    ceo|coo|chief of staff|founders?|\\w*kaufm\\w*|kauffrau|transformation|gestao`,
  ),
  // O que sobrou sem dizer a função: o assunto decide ("Estágio em Dados", "Desenvolvimento Java", "IT Specialist").
  rule("ENGINEERING", "(field|site|test) engineer"),
  rule("EDUCATION", "bolsistas?|doutores|doutorado|mestrado|(em|de) letras"),
  rule("DATA", "dados|datos|donnees|data (analy\\w*|science|engineering|governance|management|quality|visuali[sz]ation|warehous\\w*|consult\\w*)|analytics|business intelligence|statisti\\w*|estatistic\\w*|decision scientist|ml|llms?|genai|(ai|ia) (specialist|expert|lead|manager|solutions?|research\\w*)|inteligencia artificial|machine learning"),
  rule("IT", "infraestrutura|infrastruktur|infrastructure|ciberseguranca|seguranca da informacao|threat intel\\w*|incident response|fachinformatik\\w*|servicedesk|informatica|suporte|ict|ti|it (specialist|spezialist\\w*|support\\w*|administrat\\w*|operations|infrastru\\w*)"),
  rule(
    "SOFTWARE",
    `developer|developpeu\\w*|\\w*entwickler\\w*|\\w*ontwikkelaar\\w*|\\w*utvecklare|programmer|programador\\w*|programacao|desenvolvedor\\w*|desenvolvimento( de)? (web|software|sistemas|mobile|java|php|python|net|front end|back end|jogos)
    front ?end|back ?end|full ?stack|software|engineer|engineers|tech lead|sistemas (de|da) informac(ao|oes)|(ciencias?|engenharia) d[ae] computacao|tecnologia`,
  ),
];

/** Departamentos usados como etiqueta, que num título não diriam nada. */
const TAG_RULES: [Area, RegExp][] = [
  rule("IT", "(system|network|applications?|server)s?( and network)? administration|help ?desk|(it|network|cyber|information|cloud) ?security|cyber\\w*|infrastructure\\w*|devops"),
  rule("DATA", "data|data science\\w*|ai|ml|machine learning|analytics|business intelligence"),
  rule("ENGINEERING", "research (and )?development|r d"),
  rule("SOFTWARE", "software\\w*|entwicklung|information technology|it|tech|technology|(?<!(business|corporate|sustainable) )development|developer"),
  rule("ENGINEERING", "engineering|hardware"),
  rule("PRODUCT", "products?|project management"),
];

/** Consultoria existe em qualquer área: só decide quando nem o resto do título nem as etiquetas disserem. */
const CONSULTING = /\b(consult(ant|ants|ing|or|ora|oria)|\w*berater\w*|\w*beratung\w*|advisor|adviseur)\b/;

const test = (rules: [Area, RegExp][], text: string): Area | null => rules.find(([, re]) => re.test(text))?.[0] ?? null;

function fromTitle(title: string): Area | null {
  const text = normalizeText(title);
  // "Programador CNC" e "programador de produção" não programam computadores.
  if (/\b(cnc|clp|pcp|programador\w* de (producao|manutencao))\b/.test(text)) return "ENGINEERING";
  const occupation = occupationFromTitle(title);
  if (occupation?.slug === "sistemas-embarcados") return /\b(software|firmware|embedded|entwickler\w*)\b/.test(text) ? "SOFTWARE" : "ENGINEERING";
  return (occupation && OCCUPATION_AREAS[occupation.slug]) || test(RULES, text);
}

/** O cargo costuma vir antes da vírgula, do travessão ou dos parênteses; depois vêm time, cidade e cliente. */
const headOf = (title: string): string => title.replace(/\([^)]*\)/g, " ").split(/[,|–—:]|\s-\s/)[0]!.trim();

export function detectArea(title: string, tags: readonly string[] = []): Area | typeof UNKNOWN_AREA {
  const head = headOf(title);
  const area = (head && head !== title ? fromTitle(head) : null) ?? fromTitle(title);
  if (area) return area;
  for (const tag of tags) {
    const text = normalizeText(tag);
    const found = test(TAG_RULES, text) ?? test(RULES, text);
    if (found) return found;
  }
  return CONSULTING.test(normalizeText([title, ...tags].join(" "))) ? "MANAGEMENT" : UNKNOWN_AREA;
}
