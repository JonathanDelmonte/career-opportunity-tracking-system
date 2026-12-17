"use client";

import { useActionState, useMemo } from "react";
import { createProfileAction } from "@/modules/profiles/actions";
import { countryOptions } from "@/lib/countries";
import { Field, Input, Select } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor, pickList, pickValue } from "@/components/ui/form-controls";
import { CountryMultiSelect } from "./country-multi";

export function CreateProfileForm({ suggestSelf }: { suggestSelf: boolean }) {
  const [state, action] = useActionState(createProfileAction, undefined);
  const countries = useMemo(() => countryOptions(), []);
  return (
    <form action={action} className="flex flex-col gap-5" noValidate>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Nome do perfil" htmlFor="label" required error={errorsFor(state, "label")} hint="Como o perfil aparece no seletor. Ex.: Meu perfil, Perfil do meu irmão.">
          <Input id="label" name="label" required maxLength={60} defaultValue={pickValue(state, "label", suggestSelf ? "Meu perfil" : "")} />
        </Field>
        <Field label="Relação" htmlFor="relation" required error={errorsFor(state, "relation")}>
          <Select id="relation" name="relation" defaultValue={pickValue(state, "relation", suggestSelf ? "SELF" : "FAMILY")}>
            <option value="SELF">Meu perfil</option>
            <option value="FAMILY">Familiar</option>
            <option value="OTHER">Outra pessoa</option>
          </Select>
        </Field>
        <Field label="Nome completo" htmlFor="fullName" required error={errorsFor(state, "fullName")} className="sm:col-span-2">
          <Input id="fullName" name="fullName" required maxLength={160} autoComplete="off" defaultValue={pickValue(state, "fullName", "")} />
        </Field>
        <Field
          label="Data de nascimento"
          htmlFor="birthDate"
          error={errorsFor(state, "birthDate")}
          hint="A idade é sempre calculada a partir desta data — ela define as regras de elegibilidade para menores."
        >
          <Input id="birthDate" name="birthDate" type="date" defaultValue={pickValue(state, "birthDate", "")} />
        </Field>
        <Field label="País de residência" htmlFor="countryOfResidence" error={errorsFor(state, "countryOfResidence")}>
          <Select id="countryOfResidence" name="countryOfResidence" defaultValue={pickValue(state, "countryOfResidence", "BR")}>
            <option value="">—</option>
            {countries.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Estado / região" htmlFor="state" error={errorsFor(state, "state")}>
          <Input id="state" name="state" maxLength={60} defaultValue={pickValue(state, "state", "")} />
        </Field>
        <Field label="Cidade" htmlFor="city" error={errorsFor(state, "city")}>
          <Input id="city" name="city" maxLength={100} defaultValue={pickValue(state, "city", "")} />
        </Field>
        <Field label="Nacionalidades" className="sm:col-span-2" hint="A primeira será a principal. Inclua todas as cidadanias reconhecidas (ex.: Brasil e Itália).">
          <CountryMultiSelect name="nationalities" defaultValue={pickList(state, "nationalities", ["BR"])} presets={[]} max={5} />
        </Field>
      </div>
      <FormMessage state={state} />
      <div>
        <SubmitButton pendingLabel="Criando…">Criar perfil</SubmitButton>
      </div>
    </form>
  );
}
