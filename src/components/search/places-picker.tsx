"use client";

import { useMemo, useState } from "react";
import { Globe2, MapPin, X } from "lucide-react";
import { BRAZIL_STATES } from "@/lib/brazil";
import { countryOptions } from "@/lib/countries";
import { searchCountries } from "@/lib/country-search";
import { isRegion } from "@/lib/regions";
import { normalizeText } from "@/lib/utils";
import { placeCodeLabel, STATE_CODE } from "@/modules/events/place-codes";
import { SearchPicker, type PickOption } from "@/components/ui/combobox";
import { Flag } from "@/components/ui/flag";

const REGIONS = ["EUROPE", "EU", "LATAM", "NORTH_AMERICA", "AMERICAS", "APAC", "EMEA"];
const COMMON = ["BR", "BR-MG", "BR-SP", "BR-RJ", "PT", "EUROPE"];

export function PlaceIcon({ code }: { code: string }) {
  if (isRegion(code)) return <Globe2 className="size-5 shrink-0 p-0.5 text-fg-subtle" aria-hidden />;
  if (STATE_CODE.test(code)) return <MapPin className="size-5 shrink-0 p-0.5 text-fg-subtle" aria-hidden />;
  return <Flag code={code} />;
}
const icon = (code: string) => <PlaceIcon code={code} />;

/** Países, regiões e estados do Brasil numa busca só. */
export function PlacesPicker({
  id,
  name,
  title,
  defaultValue = [],
  max = 40,
  kinds = "all",
}: {
  id: string;
  name: string;
  title: string;
  defaultValue?: readonly string[];
  max?: number;
  /** O que dá para escolher além dos países: regiões e estados do Brasil, só regiões ou nada. */
  kinds?: "all" | "regions" | "countries";
}) {
  const [codes, setCodes] = useState<readonly string[]>(defaultValue);
  const areas = useMemo<PickOption[]>(
    () =>
      kinds === "countries"
        ? []
        : [
            ...REGIONS.map((value) => ({ value, label: placeCodeLabel(value), hint: "região" })),
            ...(kinds === "all" ? BRAZIL_STATES.map((s) => ({ value: `BR-${s.code}`, label: s.name, hint: `estado, ${s.code}` })) : []),
          ],
    [kinds],
  );
  const options = useMemo(() => [...countryOptions(), ...areas], [areas]);
  const search = (query: string) => {
    const q = normalizeText(query);
    const hits = areas.filter((o) => normalizeText(o.label).includes(q) || o.value === `BR-${query.trim().toUpperCase()}`).map((o) => o.value);
    return [...hits, ...searchCountries(query)];
  };
  const toggle = (code: string) =>
    setCodes((v) => {
      if (v.includes(code)) return v.filter((c) => c !== code);
      // O Brasil e um estado dele não se somam: vale a última escolha.
      const rest = STATE_CODE.test(code) ? v.filter((c) => c !== "BR") : code === "BR" ? v.filter((c) => !STATE_CODE.test(c)) : v;
      return [...rest, code].slice(0, max);
    });

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {codes.map((c) => (
        <input key={c} type="hidden" name={name} value={c} />
      ))}
      <SearchPicker
        id={id}
        title={title}
        placeholder={{ all: "Buscar país, estado ou região…", regions: "Buscar país ou região…", countries: "Buscar países…" }[kinds]}
        options={options}
        icon={icon}
        search={search}
        suggested={kinds === "countries" ? undefined : COMMON.filter((code) => kinds === "all" || !STATE_CODE.test(code))}
        allLabel="Todos os países"
        selected={codes}
        onPick={toggle}
        keepOpen
      />
      {codes.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label={`${title}: escolhidos`}>
          {codes.map((code) => (
            <li key={code} className="inline-flex h-9 items-center gap-1.5 rounded-full border border-line-strong bg-ink-850 pl-1.5 pr-1 text-[13px] text-fg">
              <PlaceIcon code={code} />
              {placeCodeLabel(code)}
              <button
                type="button"
                onClick={() => toggle(code)}
                aria-label={`Remover ${placeCodeLabel(code)}`}
                className="inline-flex size-7 items-center justify-center rounded-full text-fg-subtle hover:bg-white/[0.08] hover:text-fg"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
