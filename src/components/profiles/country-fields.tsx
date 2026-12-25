"use client";

import { useMemo, useState } from "react";
import { Plus, Star, X } from "lucide-react";
import { REGION_PRESETS, countryName, countryOptions } from "@/lib/countries";
import { hasNationalityName, nationalityName, searchCountries } from "@/lib/country-search";
import { languageOptions } from "@/lib/languages";
import { cn } from "@/lib/utils";
import { Combobox, SearchPicker, type PickOption } from "@/components/ui/combobox";
import { Flag } from "@/components/ui/flag";

/** Mais procurados por quem usa o Farol: aparecem antes da lista completa. */
const COMMON_COUNTRIES = ["BR", "PT", "IT", "ES", "DE", "US", "GB", "FR", "CA", "IE"];
const COMMON_NATIONALITIES = ["BR", "PT", "IT", "ES", "DE", "US"];
const COMMON_LANGUAGES = ["pt", "en", "es", "it", "fr", "de"];

const flag = (code: string) => <Flag code={code} />;

/** Um país, com bandeira e busca por nome, sigla ou nacionalidade. */
export function CountrySelect({
  id,
  name,
  title = "País",
  ...props
}: {
  id: string;
  name: string;
  title?: string;
  defaultValue?: string;
  onChange?: (code: string) => void;
  placeholder?: string;
  clearable?: boolean;
  invalid?: boolean;
  className?: string;
}) {
  const options = useMemo(() => countryOptions(), []);
  return (
    <Combobox
      id={id}
      name={name}
      title={title}
      options={options}
      icon={flag}
      search={searchCountries}
      searchPlaceholder="Buscar país…"
      suggested={COMMON_COUNTRIES}
      allLabel="Todos os países"
      placeholder="Escolha o país"
      {...props}
    />
  );
}

export function LanguageSelect({ id, name, ...props }: { id: string; name: string; defaultValue?: string; invalid?: boolean }) {
  const options = useMemo(() => languageOptions(), []);
  return (
    <Combobox
      id={id}
      name={name}
      title="Idioma"
      options={options}
      searchPlaceholder="Buscar idioma…"
      suggested={COMMON_LANGUAGES}
      allLabel="Todos os idiomas"
      placeholder="Escolha o idioma"
      {...props}
    />
  );
}

/** "Brasileira" com "Brasil" ao lado, em ordem alfabética da nacionalidade. */
function nationalityOptions(): PickOption[] {
  return countryOptions()
    .map(({ value, label }) => (hasNationalityName(value) ? { value, label: nationalityName(value), hint: label } : { value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
}

/**
 * Nacionalidades: busca sempre à vista e as escolhidas em cartões grandes logo abaixo.
 * A primeira é a principal (é nessa ordem que o servidor grava).
 */
export function NationalityPicker({
  id,
  name,
  defaultValue = [],
  max = 5,
  onChange,
}: {
  id: string;
  name: string;
  defaultValue?: readonly string[];
  max?: number;
  onChange?: (codes: readonly string[]) => void;
}) {
  const [codes, setCodes] = useState<readonly string[]>(defaultValue);
  const options = useMemo(() => nationalityOptions(), []);
  const set = (next: readonly string[]) => {
    setCodes(next);
    onChange?.(next);
  };
  const toggle = (code: string) => {
    if (codes.includes(code)) set(codes.filter((c) => c !== code));
    else if (codes.length < max) set([...codes, code]);
  };
  const full = codes.length >= max;
  const ideas = COMMON_NATIONALITIES.filter((c) => !codes.includes(c));

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {codes.map((c) => (
        <input key={c} type="hidden" name={name} value={c} />
      ))}

      <SearchPicker
        id={id}
        title="Nacionalidades"
        placeholder={full ? `Limite de ${max} nacionalidades` : "Buscar país ou nacionalidade…"}
        disabled={full}
        options={options}
        icon={flag}
        search={searchCountries}
        suggested={COMMON_NATIONALITIES}
        allLabel="Todas as nacionalidades"
        selected={codes}
        onPick={toggle}
      />

      {codes.length ? (
        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2" aria-label="Nacionalidades escolhidas">
          {codes.map((code, i) => (
            <li
              key={code}
              className={cn(
                "flex animate-pop items-center gap-3 rounded-xl border p-3",
                i === 0 ? "border-accent/40 bg-accent/[0.07]" : "border-line-strong bg-ink-850",
              )}
            >
              <Flag code={code} size="lg" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-medium text-fg">{nationalityName(code)}</p>
                <p className="flex min-w-0 items-center gap-1.5 text-[13px] text-fg-subtle">
                  <span className="truncate">{countryName(code)}</span>
                  {i === 0 && codes.length > 1 ? (
                    <span className="inline-flex shrink-0 items-center gap-1 text-accent">
                      <Star className="size-3 fill-current" aria-hidden /> Principal
                    </span>
                  ) : i > 0 ? (
                    <button
                      type="button"
                      onClick={() => set([code, ...codes.filter((c) => c !== code)])}
                      className="shrink-0 rounded underline decoration-white/25 underline-offset-2 hover:text-fg"
                    >
                      Tornar principal
                    </button>
                  ) : null}
                </p>
              </div>
              <button
                type="button"
                onClick={() => toggle(code)}
                aria-label={`Remover ${nationalityName(code)}`}
                className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-fg-subtle hover:bg-white/[0.06] hover:text-fg"
              >
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {!full && ideas.length ? (
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Nacionalidades mais comuns">
          <span className="w-full text-[13px] text-fg-subtle">{codes.length ? "Tem outra cidadania?" : "Ou toque em uma das mais comuns:"}</span>
          {ideas.map((code) => (
            <button
              key={code}
              type="button"
              onClick={() => toggle(code)}
              className="inline-flex h-10 items-center gap-2 rounded-full border border-line-strong bg-ink-850 pl-1.5 pr-3.5 text-sm text-fg-muted transition-colors hover:border-accent/50 hover:text-fg sm:h-9"
            >
              <Flag code={code} size="sm" className="size-6" />
              {nationalityName(code)}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const REGIONS = [
  { key: "EU", label: "União Europeia" },
  { key: "EU_FREE_MOVEMENT", label: "Europa com livre circulação" },
  { key: "MERCOSUR", label: "Mercosul" },
] as const;

const COLLAPSED = 12;

/** Vários países de uma vez: busca, atalhos por região e etiquetas com bandeira. */
export function CountriesPicker({ id, name, title = "Países de interesse", defaultValue = [], max = 60 }: { id: string; name: string; title?: string; defaultValue?: readonly string[]; max?: number }) {
  const [codes, setCodes] = useState<readonly string[]>(defaultValue);
  const [expanded, setExpanded] = useState(false);
  const options = useMemo(() => countryOptions(), []);
  const toggle = (code: string) =>
    setCodes((current) => (current.includes(code) ? current.filter((c) => c !== code) : [...current, code].slice(0, max)));
  const shown = expanded || codes.length <= COLLAPSED + 2 ? codes : codes.slice(0, COLLAPSED);

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {codes.map((c) => (
        <input key={c} type="hidden" name={name} value={c} />
      ))}
      <SearchPicker
        id={id}
        title={title}
        placeholder="Buscar países…"
        options={options}
        icon={flag}
        search={searchCountries}
        suggested={COMMON_COUNTRIES}
        allLabel="Todos os países"
        selected={codes}
        onPick={toggle}
        keepOpen
      />
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`${title}: adicionar uma região inteira`}>
        {REGIONS.map(({ key, label }) => {
          const members = REGION_PRESETS[key]!.countries;
          const complete = members.every((c) => codes.includes(c));
          return (
            <button
              key={key}
              type="button"
              aria-pressed={complete}
              onClick={() =>
                setCodes((current) =>
                  complete ? current.filter((c) => !members.includes(c)) : [...new Set([...current, ...members])].slice(0, max),
                )
              }
              className={cn(
                "inline-flex h-9 items-center gap-1.5 rounded-full border px-3.5 text-[13px] transition-colors",
                complete ? "border-accent/60 bg-accent/[0.12] text-fg" : "border-dashed border-white/15 text-fg-muted hover:border-accent/50 hover:text-fg",
              )}
            >
              {complete ? <X className="size-3.5" aria-hidden /> : <Plus className="size-3.5" aria-hidden />}
              {label}
              <span className="num text-fg-subtle">{members.length}</span>
            </button>
          );
        })}
      </div>
      {codes.length ? (
        <ul className="flex flex-wrap gap-1.5" aria-label={`${title}: escolhidos`}>
          {shown.map((code) => (
            <li key={code} className="inline-flex h-9 items-center gap-2 rounded-full border border-line-strong bg-ink-850 pl-1.5 pr-1 text-[13px] text-fg">
              <Flag code={code} size="sm" />
              {countryName(code)}
              <button
                type="button"
                onClick={() => toggle(code)}
                aria-label={`Remover ${countryName(code)}`}
                className="inline-flex size-7 items-center justify-center rounded-full text-fg-subtle hover:bg-white/[0.08] hover:text-fg"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
          {codes.length > shown.length ? (
            <li>
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="inline-flex h-9 items-center rounded-full bg-white/[0.06] px-3.5 text-[13px] text-fg hover:bg-white/[0.1]"
              >
                Ver mais {codes.length - shown.length}
              </button>
            </li>
          ) : null}
          <li>
            <button type="button" onClick={() => setCodes([])} className="inline-flex h-9 items-center rounded-full px-3 text-[13px] text-fg-muted hover:text-fg">
              Limpar tudo
            </button>
          </li>
        </ul>
      ) : null}
    </div>
  );
}

/** Uma nacionalidade ("Brasileira"), para os formulários de edição. */
export function NationalitySelect({ id, name, ...props }: { id: string; name: string; defaultValue?: string; invalid?: boolean }) {
  const options = useMemo(() => nationalityOptions(), []);
  return (
    <Combobox
      id={id}
      name={name}
      title="Nacionalidade"
      options={options}
      icon={flag}
      search={searchCountries}
      searchPlaceholder="Buscar país ou nacionalidade…"
      suggested={COMMON_NATIONALITIES}
      allLabel="Todas as nacionalidades"
      placeholder="Escolha a nacionalidade"
      {...props}
    />
  );
}
