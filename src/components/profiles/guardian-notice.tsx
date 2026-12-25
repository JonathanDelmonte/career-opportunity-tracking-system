import type { ReactNode } from "react";
import Link from "@/components/ui/link";
import { ShieldAlert } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { Notice } from "@/components/ui/layout";

/** Perfil de menor sem a autorização do responsável: diz o que fica parado e leva até onde ela se registra. */
export function GuardianNotice({ profileId, className, children }: { profileId: string; className?: string; children: ReactNode }) {
  return (
    <Notice tone="warning" icon={<ShieldAlert />} title="Falta a autorização do responsável" className={className}>
      <p>{children}</p>
      <Link href={`/perfis/${profileId}/dados#responsavel`} className={buttonClass("secondary", "sm", "mt-2")}>
        Registrar autorização
      </Link>
    </Notice>
  );
}
