"use client";

import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Loader2 } from "lucide-react";
import { buttonClass } from "@/components/ui/button";
import { ChoiceGroup, MultiChoice, Switch, type Choice } from "@/components/ui/choice";
import { DateField } from "@/components/ui/date-field";
import { Field } from "@/components/ui/field";
import { TagInput } from "@/components/ui/list-input";
import { PlacesPicker } from "./places-picker";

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

const wide = "@md:col-span-2";
const heading = "text-[13px] font-semibold text-fg @md:col-span-2";

/** Filtros da busca de eventos. Tudo vai para o endereço da página; sem JavaScript, o formulário também funciona. */
export function EventFilterForm({ values, themes, types, formats, languages, periods, fixed, keep }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const groups = new Map<string, string[]>();
    for (const [key, raw] of new FormData(form)) {
      const items = String(raw).split(/[;\n]/).map((v) => v.trim()).filter(Boolean);
      if (items.length) groups.set(key, [...(groups.get(key) ?? []), ...items.map((v) => (v === "on" ? "1" : v))]);
    }
    // Com lugar escolhido, "em qualquer lugar" não faz sentido.
    if (groups.has("cidade") || groups.has("pais")) groups.delete("onde");
    if (groups.has("ate")) groups.delete("periodo");
    let path = "/eventos";
    if (fixed && groups.get("categoria")?.join() === fixed.slug) {
      path = fixed.path;
      groups.delete("categoria");
    }
    const params = new URLSearchParams([...groups].map(([k, v]) => [k, [...new Set(v)].join(";")]));
    form.closest("details")?.removeAttribute("open");
    start(() => router.push(params.size ? `${path}?${params}` : path));
  };

  return (
    <form method="get" action="/eventos" onSubmit={submit} className="@container">
      <input type="hidden" name="onde" value="mundo" />
      {keep.map((k) => (
        <input key={k.name} type="hidden" name={k.name} value={k.value} />
      ))}
      <div className="grid grid-cols-1 gap-x-4 gap-y-5 @md:grid-cols-2">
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
          <PlacesPicker id="f-out" name="fora" title="Países a deixar de fora" countriesOnly defaultValue={values.excludedCountries} />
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
      </div>
      <div className="mt-6 flex justify-end">
        <button type="submit" disabled={pending} className={buttonClass("accent", "md", "max-sm:h-11 max-sm:flex-1")}>
          {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
          Aplicar filtros
        </button>
      </div>
    </form>
  );
}
