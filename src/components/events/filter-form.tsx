"use client";

import { FilterForm } from "@/components/search/filter-form";
import { fieldHeading, wideField } from "@/components/search/form-classes";
import { PlacesPicker } from "@/components/search/places-picker";
import { ChoiceGroup, MultiChoice, Switch, type Choice } from "@/components/ui/choice";
import { DateField } from "@/components/ui/date-field";
import { Field } from "@/components/ui/field";
import { TagInput } from "@/components/ui/list-input";

export interface FilterValues {
  categories: string[];
  keywords: string[];
  excludedKeywords: string[];
  cities: string[];
  places: string[];
  excludedCountries: string[];
  formats: string[];
  period: string;
  from: string;
  until: string;
  freeOnly: boolean;
  languages: string[];
  uncategorized: boolean;
}

interface Props {
  values: FilterValues;
  themes: Choice[];
  types: Choice[];
  formats: Choice[];
  languages: Choice[];
  periods: Choice[];
  /** Página própria de uma categoria: enquanto ela for a única escolhida, a busca continua lá. */
  fixed: { slug: string; path: string } | null;
  /** O que a busca precisa manter: agenda e operação. */
  keep: { name: string; value: string }[];
}

const wide = wideField;
const heading = fieldHeading;

/** Filtros da busca de eventos. */
export function EventFilterForm({ values, themes, types, formats, languages, periods, fixed, keep }: Props) {
  const adjust = (groups: Map<string, string[]>) => {
    // Com lugar escolhido, "em qualquer lugar" não faz sentido.
    if (groups.has("cidade") || groups.has("pais")) groups.delete("onde");
    if (groups.has("ate")) groups.delete("periodo");
    if (!fixed || groups.get("categoria")?.join() !== fixed.slug) return;
    groups.delete("categoria");
    return fixed.path;
  };

  return (
    <FilterForm href="/eventos" adjust={adjust}>
      <input type="hidden" name="onde" value="mundo" />
      {keep.map((k) => (
        <input key={k.name} type="hidden" name={k.name} value={k.value} />
      ))}
      <Field label="Assuntos" htmlFor="f-themes" group className={wide}>
        <MultiChoice id="f-themes" name="categoria" label="Assuntos" options={themes} defaultValue={values.categories.filter((c) => themes.some((t) => t.value === c))} />
      </Field>
      <Field label="Tipos de evento" htmlFor="f-types" group className={wide}>
        <MultiChoice id="f-types" name="categoria" label="Tipos de evento" options={types} defaultValue={values.categories.filter((c) => types.some((t) => t.value === c))} />
      </Field>
      <Field label="Com alguma destas palavras" htmlFor="f-words">
        <TagInput id="f-words" name="palavras" separator={"\n"} defaultValue={values.keywords} placeholder="Ex.: robótica" />
      </Field>
      <Field label="Sem estas palavras" htmlFor="f-without">
        <TagInput id="f-without" name="sem" separator={"\n"} defaultValue={values.excludedKeywords} placeholder="Ex.: criptomoedas" />
      </Field>

      <h3 className={heading}>Onde</h3>
      <Field label="Países, estados ou regiões" htmlFor="f-places" group>
        <PlacesPicker id="f-places" name="pais" title="Países, estados ou regiões" defaultValue={values.places} />
      </Field>
      <Field label="Cidades" htmlFor="f-cities" hint="A busca fica nelas, e não no país inteiro. Se houver outra com o mesmo nome, escreva o estado: Santa Luzia, MG.">
        <TagInput id="f-cities" name="cidade" separator={"\n"} commas={false} defaultValue={values.cities} placeholder="Ex.: Juiz de Fora" />
      </Field>
      <Field label="Modalidade" htmlFor="f-formats" group hint="Com um lugar escolhido, os eventos online só entram se você marcar “Online”.">
        <MultiChoice id="f-formats" name="formato" label="Modalidade" options={formats} defaultValue={values.formats} />
      </Field>
      <Field label="Deixar países de fora" htmlFor="f-out" group>
        <PlacesPicker id="f-out" name="fora" title="Países a deixar de fora" kinds="countries" defaultValue={values.excludedCountries} />
      </Field>

      <h3 className={heading}>Quando e quanto</h3>
      <Field label="Nos próximos" htmlFor="f-period" group className={wide}>
        <ChoiceGroup id="f-period" name="periodo" label="Nos próximos" options={periods} defaultValue={values.period} />
      </Field>
      <Field label="A partir de" htmlFor="f-from">
        <DateField id="f-from" name="de" title="A partir de" defaultValue={values.from} />
      </Field>
      <Field label="Até" htmlFor="f-until" hint="Com esta data, o prazo acima não conta.">
        <DateField id="f-until" name="ate" title="Até" defaultValue={values.until} />
      </Field>
      <Switch name="gratis" label="Só gratuitos" help="Só os que a fonte informa como gratuitos." defaultChecked={values.freeOnly} />
      <Switch name="todos" label="Mostrar também os sem categoria" help="Encontros sociais e outros que o Farol não soube classificar." defaultChecked={values.uncategorized} />
      <Field label="Idioma do evento" htmlFor="f-lang" group hint="Os que não informam o idioma continuam na lista." className={wide}>
        <MultiChoice id="f-lang" name="idioma" label="Idioma do evento" options={languages} defaultValue={values.languages} />
      </Field>
    </FilterForm>
  );
}
