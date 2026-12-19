import { nationalityName } from "@/lib/country-search";
import { placeText } from "@/lib/place";
import { cn } from "@/lib/utils";
import { FlagStack } from "@/components/ui/flag";

interface Origin {
  nationalities: { countryCode: string }[];
  personal: { city: string | null; state: string | null; countryOfResidence: string | null } | null;
}

/** Bandeiras das cidadanias e, ao lado, onde a pessoa mora. */
export function OriginLine({ profile, className }: { profile: Origin; className?: string }) {
  const { personal } = profile;
  const flags = profile.nationalities.map((n) => n.countryCode);
  const place = placeText(personal && { city: personal.city, state: personal.state, country: personal.countryOfResidence });
  if (!flags.length && !place) return null;
  return (
    <p className={cn("flex items-center gap-2", className)}>
      {flags.length ? (
        <span role="img" aria-label={`Nacionalidades: ${flags.map((c) => nationalityName(c)).join(", ")}`}>
          <FlagStack codes={flags} size="sm" />
        </span>
      ) : null}
      {place}
    </p>
  );
}
