import { countryName } from "@/lib/countries";
import type { EligibilityStatus } from "@/modules/eligibility/minors";
import type { JobBreakdown } from "@/modules/opportunities/breakdown";
import { ABROAD, areaSlug, kindLabel, NO_PLACE, opportunitiesHref, placeFilterLabel, REMOTE, type OpportunityFilters, type OpportunityPage } from "@/modules/opportunities/filters";
import { ELIGIBILITY_LABELS, sourceName } from "@/modules/opportunities/present";
import { areaLabel } from "@/modules/sources/areas";
import { FilterForm } from "@/components/search/filter-form";
import { wideField } from "@/components/search/form-classes";
import { MultiChoice } from "@/components/ui/choice";
import { Field, Select } from "@/components/ui/field";

const ELIGIBILITY_ORDER = ["ELIGIBLE", "CONDITIONAL", "UNKNOWN", "INELIGIBLE"] as const;
const SPECIAL = [REMOTE, ABROAD, NO_PLACE];

interface Props {
  filters: OpportunityFilters;
  at: OpportunityPage | null;
  /** As vagas da aba aberta: cada opção diz quantas tem, e a que não tem nenhuma não aparece. */
  breakdown: JobBreakdown;
  eligibility: Partial<Record<EligibilityStatus, number>>;
  home: string;
  operations: { id: string; name: string }[];
  sources: string[];
}

/** Filtros da lista de vagas do perfil. */
export function ListFilterForm({ filters, at, breakdown, eligibility, home, operations, sources }: Props) {
  /** As opções que têm vagas e as escolhidas, mesmo sem nenhuma. */
  const choices = (slices: { key: string; count: number }[], chosen: string[], value: (key: string) => string, label: (key: string) => string) =>
    [...slices, ...chosen.filter((key) => !slices.some((s) => s.key === key)).map((key) => ({ key, count: 0 }))].map((s) => ({ value: value(s.key), label: label(s.key), count: s.count }));
  const kinds = choices(breakdown.kinds, filters.kinds, String, (k) => kindLabel(k as OpportunityFilters["kinds"][number]));
  const areas = choices(breakdown.areas, filters.areas, areaSlug, areaLabel);

  const places = new Map<string, number>([...breakdown.places.map((p): [string, number] => [p.key, p.count]), [ABROAD, breakdown.abroad]]);
  const place = (key: string) =>
    places.get(key) || filters.place === key ? (
      <option key={key} value={key}>
        {placeFilterLabel(key, home)} ({places.get(key) ?? 0})
      </option>
    ) : null;
  const countries = [...new Set([...places.keys(), ...(filters.place ? [filters.place] : [])])].filter((key) => !SPECIAL.includes(key) && key !== home).sort((a, b) => countryName(a).localeCompare(countryName(b), "pt-BR"));
  const abroadOnly = at?.fixed.place === ABROAD;

  return (
    <FilterForm href={opportunitiesHref({ tab: filters.tab, q: filters.q, sort: filters.sort }, at)}>
      {at?.fixed.kinds || !kinds.length ? null : (
        <Field label="Tipo" htmlFor="l-kinds" group className={wideField}>
          <MultiChoice id="l-kinds" name="tipo" label="Tipo" options={kinds} defaultValue={filters.kinds} />
        </Field>
      )}
      {areas.length ? (
        <Field label="Área" htmlFor="l-areas" group className={wideField}>
          <MultiChoice id="l-areas" name="area" label="Área" options={areas} defaultValue={filters.areas.map(areaSlug)} />
        </Field>
      ) : null}
      <Field label={abroadOnly ? "País" : "Lugar"} htmlFor="l-place" hint={abroadOnly ? undefined : "Os países valem para as presenciais e híbridas."}>
        <Select id="l-place" name="lugar" defaultValue={(filters.place !== at?.fixed.place && filters.place) || ""}>
          <option value="">{abroadOnly ? "Qualquer país" : "Qualquer lugar"}</option>
          {abroadOnly ? null : [REMOTE, home, ABROAD, NO_PLACE].map(place)}
          {countries.length ? abroadOnly ? countries.map(place) : <optgroup label="Por país">{countries.map(place)}</optgroup> : null}
        </Select>
      </Field>
      <Field label="Elegibilidade" htmlFor="l-eligibility">
        <Select id="l-eligibility" name="elegibilidade" defaultValue={filters.eligibility ?? ""}>
          <option value="">Qualquer uma</option>
          {ELIGIBILITY_ORDER.map((s) => (
            <option key={s} value={s}>
              {ELIGIBILITY_LABELS[s]} ({eligibility[s] ?? 0})
            </option>
          ))}
        </Select>
      </Field>
      {operations.length ? (
        <Field label="Operação" htmlFor="l-operation">
          <Select id="l-operation" name="operacao" defaultValue={filters.operationId ?? ""}>
            <option value="">Todas</option>
            {operations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
      {sources.length > 1 ? (
        <Field label="Fonte" htmlFor="l-source">
          <Select id="l-source" name="fonte" defaultValue={filters.source ?? ""}>
            <option value="">Todas</option>
            {sources.map((s) => (
              <option key={s} value={s}>
                {sourceName(s)}
              </option>
            ))}
          </Select>
        </Field>
      ) : null}
    </FilterForm>
  );
}
