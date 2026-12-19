import type { Metadata } from "next";
import { IdCard, ShieldCheck, UserCheck } from "lucide-react";
import { getProfile } from "@/modules/profiles/loader";
import { translationLangsFor } from "@/modules/profiles/derived";
import { revokeGuardianAction } from "@/modules/profiles/actions";
import { toDateInput, formatDateTime } from "@/lib/dates";
import { Notice } from "@/components/ui/layout";
import { Badge } from "@/components/ui/badge";
import { ConfirmSubmit } from "@/components/ui/form-controls";
import { GuardianForm, PersonalForm } from "@/components/profiles/profile-forms";
import { SectionHeader } from "@/components/profiles/section-header";

export const metadata: Metadata = { title: "Dados pessoais" };

function flat(t: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (t && typeof t === "object")
    for (const [lang, f] of Object.entries(t as Record<string, Record<string, string>>))
      for (const [k, v] of Object.entries(f ?? {})) out[`tr.${lang}.${k}`] = String(v);
  return out;
}

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  const p = await getProfile(profileId);
  const per = p.personal;
  const values = {
    fullName: per?.fullName,
    preferredName: per?.preferredName,
    birthDate: toDateInput(per?.birthDate),
    countryOfResidence: per?.countryOfResidence,
    state: per?.state,
    city: per?.city,
    contactEmail: per?.contactEmail,
    phone: per?.phone,
    address: per?.address,
    linkedinUrl: per?.linkedinUrl,
    githubUrl: per?.githubUrl,
    portfolioUrl: per?.portfolioUrl,
    websiteUrl: per?.websiteUrl,
    headline: per?.headline,
    summary: per?.summary,
    ...flat(per?.translations),
  };
  const showGuardian = p.isMinor || Boolean(per?.guardianName);

  return (
    <>
      <SectionHeader icon={<IdCard />} title="Dados pessoais" description="Quem é a pessoa, como falar com ela e como ela se apresenta." />
      <PersonalForm profileId={p.id} values={values} langs={translationLangsFor(p)} />

      {showGuardian ? (
        <section id="responsavel" aria-labelledby="h-responsavel" className="surface mt-8 scroll-mt-20 p-5 sm:p-6">
          <div className="@container">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h3 id="h-responsavel" className="text-base font-semibold tracking-tight text-fg">
                Responsável legal
              </h3>
              {per?.guardianConsentAt ? <Badge tone="success">Autorizado</Badge> : <Badge tone="warning">Falta autorizar</Badge>}
            </div>
            <p className="mb-5 mt-0.5 max-w-2xl text-[13px] leading-relaxed text-fg-subtle">
              Para menores de 18 anos. Os dados devem ser usados no melhor interesse do adolescente (LGPD, art. 14), e contratos de estágio e aprendizagem
              exigem a participação do responsável.
            </p>
            {per?.guardianConsentAt ? (
              <Notice tone="success" icon={<UserCheck />} className="mb-5">
                <span className="text-fg">{per.guardianName}</span> autorizou em {formatDateTime(per.guardianConsentAt)}.
                <form action={revokeGuardianAction} className="mt-2">
                  <input type="hidden" name="_profileId" value={p.id} />
                  <ConfirmSubmit confirmLabel="Confirmar revogação" variant="secondary">
                    Revogar autorização
                  </ConfirmSubmit>
                </form>
              </Notice>
            ) : null}
            <GuardianForm profileId={p.id} values={{ guardianName: per?.guardianName, guardianContact: per?.guardianContact }} />
          </div>
        </section>
      ) : null}

      <p className="mt-5 flex items-start gap-2 text-[13px] leading-snug text-fg-subtle">
        <ShieldCheck className="mt-px size-4 shrink-0 text-success" aria-hidden /> Contato, endereço e dados do responsável ficam criptografados. Nada é
        compartilhado com terceiros.
      </p>
    </>
  );
}
