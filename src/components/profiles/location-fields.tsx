"use client";

import { useState } from "react";
import { BRAZIL_STATES, canonicalState } from "@/lib/brazil";
import type { FormState } from "@/lib/forms";
import { Field, Input } from "@/components/ui/field";
import { Combobox } from "@/components/ui/combobox";
import { errorsFor } from "@/components/ui/form-controls";
import { CountrySelect } from "./country-fields";

const STATES = BRAZIL_STATES.map((s) => ({ value: s.name, label: s.name, hint: s.code }));

export interface Place {
  country: string;
  state: string;
  city: string;
}

/** País, estado e cidade. No Brasil o estado é escolhido numa lista; em outros países é texto livre. */
export function LocationFields({ state, defaults, onChange }: { state: FormState; defaults: Place; onChange?: (place: Place) => void }) {
  const [place, setPlace] = useState<Place>(() => ({
    ...defaults,
    state: defaults.country === "BR" ? canonicalState(defaults.state) : defaults.state,
  }));
  const brazil = place.country === "BR";
  const update = (part: Partial<Place>) => {
    const next = { ...place, ...part };
    setPlace(next);
    onChange?.(next);
  };
  // Estado antigo que não está na lista (texto livre) continua aparecendo como opção.
  const states = !place.state || STATES.some((s) => s.value === place.state) ? STATES : [{ value: place.state, label: place.state, hint: "" }, ...STATES];

  return (
    <>
      <Field label="País onde mora" htmlFor="countryOfResidence" error={errorsFor(state, "countryOfResidence")}>
        <CountrySelect
          id="countryOfResidence"
          name="countryOfResidence"
          title="País onde mora"
          defaultValue={place.country}
          clearable
          onChange={(country) => update({ country, state: country === place.country ? place.state : "" })}
        />
      </Field>
      <Field label={brazil ? "Estado" : "Estado ou região"} htmlFor="state" error={errorsFor(state, "state")}>
        {brazil ? (
          <Combobox
            key="br"
            id="state"
            name="state"
            title="Estado"
            options={states}
            defaultValue={place.state}
            onChange={(v) => update({ state: v })}
            placeholder="Escolha o estado"
            searchPlaceholder="Buscar estado ou sigla…"
            clearable
          />
        ) : (
          <Input id="state" name="state" maxLength={60} value={place.state} onChange={(e) => update({ state: e.target.value })} />
        )}
      </Field>
      <Field label="Cidade" htmlFor="city" error={errorsFor(state, "city")}>
        <Input id="city" name="city" maxLength={100} autoComplete="off" value={place.city} onChange={(e) => update({ city: e.target.value })} />
      </Field>
    </>
  );
}
