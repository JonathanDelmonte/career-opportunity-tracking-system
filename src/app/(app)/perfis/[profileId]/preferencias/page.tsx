import type { Metadata } from "next";
import { SlidersHorizontal } from "lucide-react";
import { getProfile } from "@/modules/profiles/loader";
import { toDateInput } from "@/lib/dates";
import { PreferencesForm } from "@/components/profiles/profile-forms";
import { SectionHeader } from "@/components/profiles/section-header";

export const metadata: Metadata = { title: "Preferências" };

export default async function Page({ params }: { params: Promise<{ profileId: string }> }) {
  const { profileId } = await params;
  const p = await getProfile(profileId);
  const pr = p.preferences;
  const values = {
    desiredRoles: pr?.desiredRoles ?? [],
    desiredAreas: pr?.desiredAreas ?? [],
    workModes: pr?.workModes ?? [],
    contractTypes: pr?.contractTypes ?? [],
    openToRelocation: pr?.openToRelocation ?? false,
    relocationCountries: pr?.relocationCountries ?? [],
    availableFrom: toDateInput(pr?.availableFrom),
    weeklyHoursMax: pr?.weeklyHoursMax,
    availableShifts: pr?.availableShifts ?? [],
    salaryMin: pr?.salaryMin,
    salaryMax: pr?.salaryMax,
    salaryCurrency: pr?.salaryCurrency,
    salaryPeriod: pr?.salaryPeriod,
  };
  return (
    <>
      <SectionHeader icon={<SlidersHorizontal />} title="Preferências" description="O tipo de vaga que interessa. Tudo aqui é opcional." />
      <PreferencesForm profileId={p.id} values={values} isMinor={p.isMinor} />
    </>
  );
}
