"use client";

import { useActionState, useState } from "react";
import { saveNoticeSettingsAction, saveProfileNoticesAction } from "@/modules/notifications/settings-actions";
import { CHANNEL_LABELS, CHANNELS, NOTICE_GROUPS, NOTICE_KINDS, OUTSIDE_KINDS, channelsFor, noticeInfo, type Channel, type Choices } from "@/modules/notifications/catalog";
import { ChoiceGroup, Switch } from "@/components/ui/choice";
import { Field, Input, checkboxClass } from "@/components/ui/field";
import { errorsFor, pickBool, pickValue } from "@/components/ui/form-controls";
import { FormCard, SaveForm } from "@/components/ui/save-form";
import type { FormState } from "@/lib/forms";
import { TimeZoneSelect } from "./time-zone-select";

const wide = "@md:col-span-2";

/** Depois de um erro, a tela volta com o que a pessoa marcou, e não com o que está salvo. */
const pickChoices = (state: FormState, saved: Choices): Choices => (state && !state.ok && state.values?.choices ? (state.values.choices as Choices) : saved);

/**
 * Assunto por canal. Só aparecem os canais ligados; a escolha dos outros vai junto em campos ocultos, para
 * não se perder enquanto eles estão desligados.
 */
function Matrix({ choices, account, shown, perProfile }: { choices: Choices; account: Choices; shown: readonly Channel[]; perProfile: boolean }) {
  const kinds = OUTSIDE_KINDS.filter((k) => !(perProfile && noticeInfo(k)?.account));
  return (
    <div className={wide}>
      <table className="w-full table-fixed text-left">
        <colgroup>
          <col />
          {shown.map((c) => (
            <col key={c} className="w-16 sm:w-24" />
          ))}
        </colgroup>
        <thead>
          <tr className="text-xs text-fg-muted">
            <th scope="col" className="pb-2 font-medium">
              <span className="sr-only">Assunto</span>
            </th>
            {shown.map((c) => (
              <th key={c} scope="col" className="pb-2 text-center font-medium">
                {CHANNEL_LABELS[c]}
              </th>
            ))}
          </tr>
        </thead>
        {Object.entries(NOTICE_GROUPS).map(([group, title]) => {
          const rows = kinds.filter((k) => NOTICE_KINDS[k].group === group);
          return rows.length ? (
            <tbody key={group} className="border-t border-line">
              <tr>
                <th scope="colgroup" colSpan={shown.length + 1} className="pb-1 pt-4 text-[11px] font-medium uppercase tracking-[0.08em] text-fg-subtle">
                  {title}
                </th>
              </tr>
              {rows.map((k) => {
                const info = noticeInfo(k)!;
                const on = channelsFor(k, account, perProfile ? choices : null);
                return (
                  <tr key={k}>
                    <th scope="row" className="py-2 pr-3 align-top font-normal">
                      <span className="block text-sm leading-snug text-fg">{info.label}</span>
                      {info.help ? <span className="mt-0.5 block text-xs leading-snug text-fg-subtle">{info.help}</span> : null}
                      {CHANNELS.filter((c) => !shown.includes(c) && on.includes(c)).map((c) => (
                        <input key={c} type="hidden" name={`canal:${k}`} value={c} />
                      ))}
                    </th>
                    {shown.map((c) => (
                      <td key={c} className="align-top">
                        <label className="group mx-auto flex h-10 w-12 cursor-pointer items-center justify-center rounded-lg hover:bg-white/[0.03]">
                          <input type="checkbox" name={`canal:${k}`} value={c} defaultChecked={on.includes(c)} aria-label={`${info.label}: ${CHANNEL_LABELS[c]}`} className={checkboxClass} />
                        </label>
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          ) : null;
        })}
      </table>
    </div>
  );
}

export interface NoticeSettingsView {
  emailMode: "digest" | "now";
  /** "08:00" */
  digestAt: string;
  quiet: boolean;
  quietFrom: string;
  quietTo: string;
  timeZone: string;
  discreet: boolean;
  searchReport: boolean;
}

const EMAIL_MODES = [
  { value: "digest", label: "Um resumo por dia" },
  { value: "now", label: "Um por aviso, na hora" },
];

/** O que a conta recebe, por onde e em que horários. */
export function AccountNoticesForm({ choices: saved, shown, values }: { choices: Choices; shown: readonly Channel[]; values: NoticeSettingsView }) {
  const [state, action] = useActionState(saveNoticeSettingsAction, undefined);
  const [quiet, setQuiet] = useState(values.quiet);
  const e = (name: string) => errorsFor(state, name);
  const choices = pickChoices(state, saved);
  const clock = (name: "digestAt" | "quietFrom" | "quietTo", label: string, error: string, hint?: string) => (
    <Field label={label} htmlFor={name} error={e(error)} hint={hint}>
      <Input id={name} name={name} type="time" defaultValue={pickValue(state, name, values[name])} className="@md:max-w-40" />
    </Field>
  );
  return (
    <SaveForm action={action} state={state}>
      <FormCard title="O que avisar" description="Vale para todos os perfis que não têm escolhas próprias. Dentro do Farol, em Notificações, tudo continua aparecendo.">
        <Matrix choices={choices} account={choices} shown={shown} perProfile={false} />
      </FormCard>
      <FormCard title="Horários">
        {shown.includes("email") ? (
          <Field label="E-mails" htmlFor="emailMode" group className={wide} hint="Entrevistas, eventos do dia e segurança saem sempre na hora.">
            <ChoiceGroup id="emailMode" name="emailMode" label="E-mails" options={EMAIL_MODES} defaultValue={pickValue(state, "emailMode", values.emailMode)} />
          </Field>
        ) : (
          <input type="hidden" name="emailMode" value={values.emailMode} />
        )}
        {clock("digestAt", "Horário do resumo", "digestMinutes", "Do resumo por e-mail e do relatório das buscas.")}
        <Field label="Fuso horário" htmlFor="timeZone" error={e("timeZone")}>
          <TimeZoneSelect id="timeZone" name="timeZone" defaultValue={pickValue(state, "timeZone", values.timeZone)} />
        </Field>
        <Switch
          name="searchReport"
          label="Relatório diário das buscas"
          help="Uma vez por dia, quantas vagas e eventos cada operação trouxe e que fontes falharam."
          defaultChecked={pickBool(state, "searchReport", values.searchReport)}
          className={wide}
        />
        <Switch name="quiet" label="Horário de silêncio" help="O celular e o Telegram esperam o fim dele, menos em entrevistas, eventos do dia e segurança." checked={quiet} onChange={setQuiet} className={wide} />
        {quiet ? (
          <>
            {clock("quietFrom", "Das", "quietFrom")}
            {clock("quietTo", "Até as", "quietTo")}
          </>
        ) : null}
      </FormCard>
      <FormCard title="Discrição">
        <Switch
          name="discreet"
          label="Avisar sem dizer o assunto"
          help="A tela bloqueada, o e-mail e o Telegram mostram só “Há um aviso novo para você”, com o link para abrir no Farol."
          defaultChecked={pickBool(state, "discreet", values.discreet)}
          className={wide}
        />
      </FormCard>
    </SaveForm>
  );
}

/** Assuntos de um perfil, quando ele não segue os da conta. */
export function ProfileNoticesForm({ profileId, label, choices: saved, account, shown }: { profileId: string; label: string; choices: Choices | null; account: Choices; shown: readonly Channel[] }) {
  const [state, action] = useActionState(saveProfileNoticesAction, undefined);
  const [own, setOwn] = useState(saved !== null);
  return (
    <SaveForm action={action} state={state}>
      <input type="hidden" name="_profileId" value={profileId} />
      <FormCard title={`O que avisar sobre ${label}`} description="Horários, discrição e os avisos da conta são os mesmos para todos os perfis.">
        <Switch name="own" label="Escolhas próprias para este perfil" help="Desligado, ele segue as escolhas de Todos os perfis." checked={own} onChange={setOwn} className={wide} />
        {own ? <Matrix choices={pickChoices(state, saved ?? {})} account={account} shown={shown} perProfile /> : null}
      </FormCard>
    </SaveForm>
  );
}
