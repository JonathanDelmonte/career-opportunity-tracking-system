import { JOB_SEARCH_PATH } from "@/modules/job-search/params";
import { FilterForm } from "@/components/search/filter-form";
import { fieldHeading, wideField } from "@/components/search/form-classes";
import { PlacesPicker } from "@/components/search/places-picker";
import { ChoiceGroup, MultiChoice, Switch, type Choice } from "@/components/ui/choice";
import { Field } from "@/components/ui/field";
import { TagInput } from "@/components/ui/list-input";

export interface JobFilterValues {
  keywords: string[];
  excludedKeywords: string[];
  searchDescription: boolean;
  areas: string[];
  contractTypes: string[];
  seniorities: string[];
  countries: string[];
  excludedCountries: string[];
  cities: string[];
  workModes: string[];
  languages: string[];
  maxAgeDays: string;
  uninformed: boolean;
}

interface Props {
  values: JobFilterValues;
  areas: Choice[];
  contracts: Choice[];
  levels: Choice[];
  modes: Choice[];
  languages: Choice[];
  ages: Choice[];
}

/** Filtros da pesquisa avulsa de vagas. */
export function JobFilterForm({ values, areas, contracts, levels, modes, languages, ages }: Props) {
  return (
    <FilterForm href={JOB_SEARCH_PATH}>
      <Field label="Com alguma destas palavras" htmlFor="f-words">
        <TagInput id="f-words" name="palavras" separator={"\n"} defaultValue={values.keywords} placeholder="Ex.: recepcionista" />
      </Field>
      <Field label="Sem estas palavras no título" htmlFor="f-without">
        <TagInput id="f-without" name="sem" separator={"\n"} defaultValue={values.excludedKeywords} placeholder="Ex.: sênior" />
      </Field>
      <Switch name="descricao" label="Procurar também na descrição" help="Acha mais vagas, mas com mais ruído." defaultChecked={values.searchDescription} className={wideField} />

      <h3 className={fieldHeading}>Tipo de vaga</h3>
      <Field label="Área" htmlFor="f-areas" group className={wideField}>
        <MultiChoice id="f-areas" name="area" label="Área" options={areas} defaultValue={values.areas} />
      </Field>
      <Field label="Contrato" htmlFor="f-contracts" group className={wideField}>
        <MultiChoice id="f-contracts" name="tipo" label="Contrato" options={contracts} defaultValue={values.contractTypes} />
      </Field>
      <Field label="Nível" htmlFor="f-levels" group className={wideField}>
        <MultiChoice id="f-levels" name="nivel" label="Nível" options={levels} defaultValue={values.seniorities} />
      </Field>
      <Switch
        name="todas"
        label="Mostrar também as que não informam"
        help="Muitos anúncios não dizem o contrato, o nível ou a área."
        defaultChecked={values.uninformed}
        className={wideField}
      />

      <h3 className={fieldHeading}>Onde</h3>
      <Field label="Países ou regiões" htmlFor="f-places" group hint="Uma vaga remota só entra quando aceita quem mora neles.">
        <PlacesPicker id="f-places" name="pais" title="Países ou regiões" kinds="regions" defaultValue={values.countries} />
      </Field>
      <Field label="Cidades ou estados" htmlFor="f-cities" hint="Valem para as presenciais e híbridas. Se houver outra cidade com o mesmo nome, escreva o estado: Santa Luzia, MG.">
        <TagInput id="f-cities" name="cidade" separator={"\n"} commas={false} defaultValue={values.cities} placeholder="Ex.: Juiz de Fora ou Minas Gerais" />
      </Field>
      <Field label="Modalidade" htmlFor="f-modes" group>
        <MultiChoice id="f-modes" name="modo" label="Modalidade" options={modes} defaultValue={values.workModes} />
      </Field>
      <Field label="Deixar países de fora" htmlFor="f-out" group>
        <PlacesPicker id="f-out" name="fora" title="Países a deixar de fora" kinds="countries" defaultValue={values.excludedCountries} />
      </Field>

      <h3 className={fieldHeading}>Anúncio</h3>
      <Field label="Publicadas há no máximo" htmlFor="f-age" group className={wideField}>
        <ChoiceGroup id="f-age" name="dias" label="Publicadas há no máximo" options={ages} defaultValue={values.maxAgeDays} />
      </Field>
      <Field label="Idioma do anúncio" htmlFor="f-lang" group hint="As que não dizem o idioma continuam na lista." className={wideField}>
        <MultiChoice id="f-lang" name="idioma" label="Idioma do anúncio" options={languages} defaultValue={values.languages} />
      </Field>
    </FilterForm>
  );
}
