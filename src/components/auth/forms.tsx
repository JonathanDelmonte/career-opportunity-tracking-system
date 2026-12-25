"use client";

import { useActionState, useState } from "react";
import Link from "@/components/ui/link";
import { Eye, EyeOff } from "lucide-react";
import { acceptPrivacyAction, loginAction, signupAction, verifySecondFactorAction } from "@/modules/auth/actions";
import { PASSWORD_HINT } from "@/modules/auth/policy";
import { Field, Input, Checkbox } from "@/components/ui/field";
import { FormMessage, SubmitButton, errorsFor, pickValue } from "@/components/ui/form-controls";

function PasswordInput({ id, name, autoComplete, invalid }: { id: string; name: string; autoComplete: string; invalid?: boolean }) {
  const [visible, setVisible] = useState(false);
  return (
    <div className="relative">
      <Input
        id={id}
        name={name}
        type={visible ? "text" : "password"}
        autoComplete={autoComplete}
        required
        maxLength={128}
        aria-invalid={invalid || undefined}
        className="pr-10"
      />
      <button
        type="button"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? "Ocultar senha" : "Mostrar senha"}
        className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex size-7 items-center justify-center rounded-md text-fg-subtle hover:text-fg"
      >
        {visible ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
      </button>
    </div>
  );
}

export function LoginForm({ next }: { next: string }) {
  const [state, action] = useActionState(loginAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <Field label="E-mail" htmlFor="email" error={errorsFor(state, "email")}>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="username"
          required
          autoFocus
          defaultValue={pickValue(state, "email", "")}
          aria-invalid={Boolean(errorsFor(state, "email")) || undefined}
        />
      </Field>
      <Field label="Senha" htmlFor="password" error={errorsFor(state, "password")}>
        <PasswordInput id="password" name="password" autoComplete="current-password" invalid={Boolean(errorsFor(state, "password"))} />
      </Field>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Entrando…" className="mt-1 w-full">
        Entrar
      </SubmitButton>
    </form>
  );
}

export function SignupForm({ inviteRequired }: { inviteRequired: boolean }) {
  const [state, action] = useActionState(signupAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {inviteRequired ? (
        <Field
          label="Código de convite"
          htmlFor="inviteCode"
          error={errorsFor(state, "inviteCode")}
          hint="Peça o código a quem administra esta instalação."
        >
          <Input
            id="inviteCode"
            name="inviteCode"
            required
            maxLength={200}
            autoFocus
            autoComplete="off"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            defaultValue={pickValue(state, "inviteCode", "")}
          />
        </Field>
      ) : null}
      <Field label="Nome" htmlFor="name" error={errorsFor(state, "name")}>
        <Input
          id="name"
          name="name"
          autoComplete="name"
          required
          maxLength={120}
          autoFocus={!inviteRequired}
          defaultValue={pickValue(state, "name", "")}
        />
      </Field>
      <Field label="E-mail" htmlFor="email" error={errorsFor(state, "email")}>
        <Input id="email" name="email" type="email" autoComplete="email" required defaultValue={pickValue(state, "email", "")} />
      </Field>
      <Field
        label="Senha"
        htmlFor="password"
        error={errorsFor(state, "password")}
        hint={PASSWORD_HINT}
      >
        <PasswordInput id="password" name="password" autoComplete="new-password" invalid={Boolean(errorsFor(state, "password"))} />
      </Field>
      <div>
        <Checkbox
          name="acceptPrivacy"
          label={
            <>
              Li e aceito a{" "}
              <Link href="/privacidade" target="_blank" className="text-accent hover:underline">
                política de privacidade
              </Link>
            </>
          }
        />
        {errorsFor(state, "acceptPrivacy") ? <p className="mt-1 text-xs text-danger">{errorsFor(state, "acceptPrivacy")![0]}</p> : null}
      </div>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Criando conta…" className="mt-1 w-full">
        Criar conta
      </SubmitButton>
    </form>
  );
}

export function VerifyForm({ next }: { next: string }) {
  const [state, action] = useActionState(verifySecondFactorAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      <input type="hidden" name="next" value={next} />
      <Field label="Código" htmlFor="code" hint="Código de 6 dígitos do aplicativo autenticador ou um código de recuperação.">
        <Input
          id="code"
          name="code"
          inputMode="text"
          autoComplete="one-time-code"
          required
          autoFocus
          maxLength={24}
          className="font-mono tracking-[0.2em] text-base h-11"
        />
      </Field>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Verificando…" className="w-full">
        Verificar
      </SubmitButton>
    </form>
  );
}

export function PrivacyConsentForm({ next }: { next: string }) {
  const [state, action] = useActionState(acceptPrivacyAction, undefined);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="next" value={next} />
      <div>
        <Checkbox
          name="accept"
          label={
            <>
              Li e aceito a{" "}
              <Link href="/privacidade" target="_blank" className="text-accent hover:underline">
                política de privacidade
              </Link>
            </>
          }
        />
        {errorsFor(state, "accept") ? <p className="mt-1 text-xs text-danger">{errorsFor(state, "accept")![0]}</p> : null}
      </div>
      <FormMessage state={state} />
      <SubmitButton pendingLabel="Registrando…" className="w-full">
        Aceitar e continuar
      </SubmitButton>
    </form>
  );
}
