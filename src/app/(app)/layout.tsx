import type { ReactNode } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/modules/auth/dal";
import { hasCurrentPrivacyConsent } from "@/modules/auth/consent";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { unreadCount } from "@/modules/notifications/service";
import { calculateAge } from "@/lib/dates";
import { AppShell } from "@/components/shell/app-shell";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  // Contas criadas pelo administrador (ou após nova versão da política) aceitam a política antes de usar.
  if (!(await hasCurrentPrivacyConsent(user.id))) {
    const path = (await headers()).get("x-farol-path");
    redirect(path ? `/consentimento?next=${encodeURIComponent(path)}` : "/consentimento");
  }
  const [profiles, activeProfileId, unread] = await Promise.all([
    listProfiles(user.id),
    resolveActiveProfileId(user.id, user.activeProfileId),
    unreadCount(user.id),
  ]);
  return (
    <AppShell
      user={{ name: user.name, email: user.email }}
      profiles={profiles.map((p) => ({
        id: p.id,
        label: p.label,
        fullName: p.personal?.fullName ?? null,
        age: p.personal?.birthDate ? calculateAge(p.personal.birthDate) : null,
        accentColor: p.accentColor,
      }))}
      activeProfileId={activeProfileId}
      unread={unread}
    >
      {children}
    </AppShell>
  );
}
