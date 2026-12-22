"use client";

import { useActionState, useState, type ReactNode } from "react";
import { MapPin, ShieldCheck, UserRound, UserRoundPlus, UsersRound } from "lucide-react";
import { createProfileAction } from "@/modules/profiles/actions";
import { findBrazilState } from "@/lib/brazil";
import { countryName } from "@/lib/countries";
import { nationalityName } from "@/lib/country-search";
import { ageFromIso } from "@/lib/date-input";
import { cn } from "@/lib/utils";
import { ChoiceGroup } from "@/components/ui/choice";
import { DateField } from "@/components/ui/date-field";
import { Field, Input } from "@/components/ui/field";
import { Flag } from "@/components/ui/flag";
import { FormMessage, SubmitButton, errorsFor, pickList, pickValue } from "@/components/ui/form-controls";
import { useFocusError } from "@/components/ui/use-focus-error";
import { ProfileAvatar } from "./profile-avatar";
import { NationalityPicker } from "./country-fields";
import { LocationFields, type Place } from "./location-fields";

type Relation = "SELF" | "FAMILY" | "OTHER";

const RELATIONS = [
  { value: "SELF", label: "Meu", description: "Minhas candidaturas", icon: <UserRound /> },
  { value: "FAMILY", label: "De um familiar", description: "Irmão, filha, pai…", icon: <UsersRound /> },
  { value: "OTHER", label: "De outra pessoa", description: "Alguém que eu ajudo", icon: <UserRoundPlus /> },
];

function Step({ number, title, description, children }: { number: number; title: string; description: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`passo-${number}`} className="surface p-5 sm:p-6">
      <div className="mb-5 flex items-start gap-3.5">
        <span className="num flex size-8 shrink-0 items-center justify-center rounded-full bg-accent/[0.12] text-sm font-semibold text-accent" aria-hidden>
          {number}
        </span>
        <div className="min-w-0">
          <h2 id={`passo-${number}`} className="text-base font-semibold leading-8 tracking-tight text-fg">
            {title}
          </h2>
          <p className="text-[13px] leading-snug text-fg-subtle">{description}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

function Preview({ name, age, place, nationalities }: { name: string; age: number | null; place: Place; nationalities: readonly string[] }) {
  const where = [place.city.trim(), findBrazilState(place.state)?.code ?? place.state.trim(), place.country ? countryName(place.country) : ""].filter(Boolean).join(", ");
  return (
    <aside className="hidden lg:block" aria-label="Prévia do perfil">
      <div className="sticky top-9">
        <p className="mb-2.5 text-[13px] text-fg-subtle">Prévia do perfil</p>
        <div className="surface overflow-hidden">
          <div className="h-16 bg-gradient-to-br from-accent/25 via-blue/15 to-transparent" />
          <div className="-mt-8 px-5 pb-5">
            <ProfileAvatar name={name || "?"} accent="cyan" size="lg" className="ring-4 ring-ink-900" />
            <p className={cn("mt-3 break-words text-lg font-semibold leading-tight tracking-tight", name ? "text-fg" : "text-fg-subtle")}>{name || "Nome completo"}</p>
            {age !== null ? (
              <p className="mt-1 text-sm text-fg-muted">
                {age} {age === 1 ? "ano" : "anos"}
              </p>
            ) : null}
            {where ? (
              <p className="mt-3 flex items-start gap-2 text-[13px] text-fg-muted">
                <MapPin className="mt-0.5 size-3.5 shrink-0 text-fg-subtle" aria-hidden />
                {where}
              </p>
            ) : null}
            {nationalities.length ? (
              <ul className="mt-3 flex flex-col gap-2 border-t border-line pt-3">
                {nationalities.map((c) => (
                  <li key={c} className="flex animate-pop items-center gap-2 text-[13px] text-fg">
                    <Flag code={c} />
                    {nationalityName(c)}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
        <p className="mt-4 flex gap-2.5 text-[13px] leading-relaxed text-fg-subtle">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
          Só você vê estes dados. Dá para editar ou excluir tudo quando quiser.
        </p>
      </div>
    </aside>
  );
}

export function CreateProfileForm({ suggestSelf, userName }: { suggestSelf: boolean; userName: string }) {
  const [state, action] = useActionState(createProfileAction, undefined);
  const formRef = useFocusError(state);
  const [relation, setRelation] = useState<Relation>(() => pickValue(state, "relation", suggestSelf ? "SELF" : "FAMILY") as Relation);
  const [name, setName] = useState(() => pickValue(state, "fullName", suggestSelf ? userName : ""));
  const [birth, setBirth] = useState<string | null>(null);
  const [place, setPlace] = useState<Place>({ country: "BR", state: "", city: "" });
  const [nationalities, setNationalities] = useState<readonly string[]>([]);

  const self = relation === "SELF";
  const age = ageFromIso(birth);
  const changeRelation = (next: string) => {
    setRelation(next as Relation);
    // O nome da conta só serve para o próprio perfil; nada do que a pessoa digitou é apagado.
    if (next === "SELF" && !name.trim()) setName(userName);
    else if (next !== "SELF" && name === userName) setName("");
  };

  return (
    <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
      <form ref={formRef} action={action} className="flex min-w-0 flex-col gap-4" noValidate>
        <Step number={1} title="De quem é este perfil?" description="Cada pessoa tem o seu: dados e currículos nunca se misturam.">
          <ChoiceGroup
            name="relation"
            label="De quem é este perfil?"
            variant="cards"
            stacked
            options={RELATIONS}
            defaultValue={relation}
            onChange={changeRelation}
            className="sm:grid-cols-3"
          />
          <Field
            label={self ? "Seu nome completo" : "Nome completo da pessoa"}
            htmlFor="fullName"
            required
            error={errorsFor(state, "fullName")}
            hint="Do jeito que deve aparecer no currículo."
            className="mt-5"
          >
            <Input
              id="fullName"
              name="fullName"
              required
              maxLength={160}
              autoComplete={self ? "name" : "off"}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-11"
            />
          </Field>
        </Step>

        <Step number={2} title="Nascimento e residência" description="A idade e o lugar definem quais vagas e regras se aplicam.">
          <div className="grid grid-cols-1 gap-x-4 gap-y-5 sm:grid-cols-2">
            <Field label="Data de nascimento" htmlFor="birthDate" error={errorsFor(state, "birthDate")}>
              <DateField
                id="birthDate"
                name="birthDate"
                title="Data de nascimento"
                purpose="birth"
                defaultValue={pickValue(state, "birthDate", "")}
                invalid={Boolean(errorsFor(state, "birthDate"))}
                onChange={setBirth}
              />
              {age !== null && age < 18 ? (
                <p className="text-[13px] leading-snug text-warning">Menor de 18 anos: depois vamos pedir a autorização do responsável.</p>
              ) : null}
            </Field>
            <LocationFields state={state} defaults={place} onChange={setPlace} />
          </div>
        </Step>

        <Step
          number={3}
          title="Nacionalidades"
          description={self ? "Escolha todas as suas cidadanias. Elas mostram onde você pode trabalhar sem visto." : "Escolha todas as cidadanias da pessoa. Elas mostram onde ela pode trabalhar sem visto."}
        >
          <Field htmlFor="nationalities" error={errorsFor(state, "nationalities")}>
            <NationalityPicker id="nationalities" name="nationalities" defaultValue={pickList(state, "nationalities", [])} onChange={setNationalities} />
          </Field>
        </Step>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-3 pt-1">
          <SubmitButton variant="accent" size="lg" pendingLabel="Criando…" className="max-sm:w-full">
            Criar perfil
          </SubmitButton>
          <p className="text-[13px] text-fg-subtle">Só o nome é obrigatório. O resto pode ficar para depois.</p>
          <FormMessage state={state} className="w-full" />
        </div>
      </form>
      <Preview name={name.trim()} age={age} place={place} nationalities={nationalities} />
    </div>
  );
}
