import "server-only";
import { prisma } from "@/lib/db";
import { loadProfileAggregate } from "@/modules/profiles/aggregate";
import { formFacts } from "./form/facts";
import { decodeValues } from "./service";

export interface TextGroup {
  title: string;
  items: { label: string; value: string }[];
}

/**
 * Textos prontos para copiar: contato, carta, respostas da candidatura e banco de respostas. É o que o
 * Farol oferece nos sites cujos termos não permitem preenchimento automático (LinkedIn, Indeed...).
 */
export async function copyTexts(userId: string, profileId: string, app: { id: string; coverLetterId: string | null } | null): Promise<TextGroup[]> {
  const [profile, letter, answers, bank] = await Promise.all([
    loadProfileAggregate(userId, profileId),
    app?.coverLetterId ? prisma.coverLetter.findFirst({ where: { id: app.coverLetterId, profileId }, select: { title: true, body: true } }) : null,
    app ? prisma.applicationAnswer.findMany({ where: { applicationId: app.id, answerEnc: { not: null }, status: { in: ["READY", "REVIEW"] } }, orderBy: { position: "asc" }, take: 60 }) : [],
    prisma.answerBankEntry.findMany({ where: { profileId, reviewedAt: { not: null } }, orderBy: { updatedAt: "desc" }, take: 60, select: { question: true, answer: true } }),
  ]);
  const f = formFacts(profile);
  const contact: [string, string | null][] = [
    ["Nome completo", f.fullName],
    ["E-mail", f.email],
    ["Telefone", f.phone?.national ?? null],
    ["Cidade", [f.city, f.state].filter(Boolean).join(", ") || null],
    ["LinkedIn", f.linkedin],
    ["GitHub", f.github],
    ["Portfólio", f.portfolio],
    ["Site", f.website],
  ];
  return [
    { title: "Contato", items: contact.flatMap(([label, value]) => (value ? [{ label, value }] : [])) },
    { title: "Carta de apresentação", items: letter?.body ? [{ label: letter.title, value: letter.body }] : [] },
    { title: "Respostas desta candidatura", items: answers.map((a) => ({ label: a.question, value: decodeValues(a.applicationId, a.key, a.answerEnc).join("\n") })).filter((i) => i.value) },
    { title: "Banco de respostas", items: bank.map((b) => ({ label: b.question, value: b.answer })) },
  ].filter((g) => g.items.length);
}
