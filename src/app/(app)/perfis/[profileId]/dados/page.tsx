import type { Metadata } from "next";
import { ShieldCheck, UserCheck } from "lucide-react";
import { getProfile } from "@/modules/profiles/loader";
import { translationLangsFor } from "@/modules/profiles/derived";
import { revokeGuardianAction } from "@/modules/profiles/actions";
import { toDateInput, formatDateTime } from "@/lib/dates";
import { Panel, Notice } from "@/components/ui/layout";
import { Badge } from "@/components/ui/badge";
import { ConfirmSubmit } from "@/components/ui/form-controls";
import { GuardianForm, PersonalForm } from "@/components/profiles/profile-forms";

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
    <div className="flex flex-col gap-6">
      <Panel>
        <PersonalForm profileId={p.id} values={values} age={p.age} langs={translationLangsFor(p)} />
      </Panel>

      {showGuardian ? (
        <Panel
          id="responsavel"
          title="Responsável legal"
          description="Para menores de 18 anos. O tratamento de dados deve atender ao melhor interesse do adolescente (LGPD art. 14), e contratos de aprendizagem e estágio exigem a participação do responsável."
          actions={per?.guardianConsentAt ? <Badge tone="success">Autorização registrada</Badge> : <Badge tone="warning">Pendente</Badge>}
        >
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
        </Panel>
      ) : null}

      <p className="flex items-center gap-2 text-xs text-fg-subtle">
        <ShieldCheck className="size-3.5" aria-hidden /> Contato, endereço e dados do responsável são criptografados. Nada é compartilhado com
        terceiros.
      </p>
    </div>
  );
}
