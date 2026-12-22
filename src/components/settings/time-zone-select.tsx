import { Select } from "@/components/ui/field";

/** Fusos mais usados; o que já estava salvo entra na lista se não for um deles. */
const TIME_ZONES: { label: string; zones: [string, string][] }[] = [
  {
    label: "Brasil",
    zones: [
      ["America/Sao_Paulo", "Brasília, São Paulo, Rio, Sul"],
      ["America/Bahia", "Bahia"],
      ["America/Fortaleza", "Fortaleza e Nordeste"],
      ["America/Belem", "Belém"],
      ["America/Manaus", "Manaus"],
      ["America/Cuiaba", "Cuiabá"],
      ["America/Campo_Grande", "Campo Grande"],
      ["America/Rio_Branco", "Rio Branco"],
      ["America/Noronha", "Fernando de Noronha"],
    ],
  },
  {
    label: "Europa",
    zones: [
      ["Europe/Lisbon", "Lisboa"],
      ["Europe/London", "Londres"],
      ["Europe/Dublin", "Dublin"],
      ["Europe/Madrid", "Madri"],
      ["Europe/Rome", "Roma"],
      ["Europe/Paris", "Paris"],
      ["Europe/Berlin", "Berlim"],
      ["Europe/Amsterdam", "Amsterdã"],
      ["Europe/Zurich", "Zurique"],
    ],
  },
  {
    label: "Américas",
    zones: [
      ["America/New_York", "Nova York, Miami"],
      ["America/Chicago", "Chicago"],
      ["America/Los_Angeles", "Los Angeles"],
      ["America/Toronto", "Toronto"],
      ["America/Argentina/Buenos_Aires", "Buenos Aires"],
      ["America/Santiago", "Santiago"],
      ["America/Mexico_City", "Cidade do México"],
    ],
  },
  {
    label: "Outros",
    zones: [
      ["Asia/Dubai", "Dubai"],
      ["Asia/Tokyo", "Tóquio"],
      ["Australia/Sydney", "Sydney"],
      ["UTC", "UTC"],
    ],
  },
];
const KNOWN = new Set(TIME_ZONES.flatMap((g) => g.zones.map(([zone]) => zone)));


export function TimeZoneSelect({ id, name, defaultValue }: { id: string; name: string; defaultValue: string }) {
  return (
    <Select id={id} name={name} defaultValue={defaultValue} className="@md:max-w-sm">
      {KNOWN.has(defaultValue) ? null : <option value={defaultValue}>{defaultValue}</option>}
      {TIME_ZONES.map((g) => (
        <optgroup key={g.label} label={g.label}>
          {g.zones.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </optgroup>
      ))}
    </Select>
  );
}
