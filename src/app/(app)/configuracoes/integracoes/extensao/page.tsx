import type { Metadata } from "next";
import { ArrowLeft, Check, Puzzle, X } from "lucide-react";
import { APPLICATION_CONSENTS, hasApplicationConsent, minorWithoutGuardian } from "@/modules/applications/consent";
import { CONNECTIONS_MAX, listConnections } from "@/modules/applications/extension/connections";
import { EXTENSION_VERSION } from "@/modules/applications/extension/protocol";
import { requireUser } from "@/modules/auth/dal";
import { listProfiles, resolveActiveProfileId } from "@/modules/profiles/access";
import { Connections, ExtensionSetup } from "@/components/settings/extension-setup";
import { ButtonLink } from "@/components/ui/button";
import { EmptyState, PageHeader, Panel } from "@/components/ui/layout";

export const metadata: Metadata = { title: "Extensão do navegador" };

const SITES = [
  { name: "Greenhouse, Lever e Ashby", detail: "Preenche tudo. Eles usam CAPTCHA, então o clique em Enviar é seu." },
  { name: "Gupy e Workday", detail: "Você entra com a sua conta; o Farol preenche os dados e as perguntas objetivas. Testes de lógica, perfil e idioma são seus." },
  { name: "Site da própria empresa e outros sistemas de vagas", detail: "Reconhece os campos da página, inclusive em SmartRecruiters, Workable, Recruitee e Personio. A extensão pede a sua permissão em cada site novo." },
  { name: "LinkedIn, Indeed e Glassdoor", detail: "Não preenche: os termos deles proíbem, e a sua conta corre risco. O Farol deixa os textos prontos para copiar na candidatura." },
  { name: "GitHub", detail: "Não preenche: lá está só o anúncio, e os comentários são públicos. O Farol leva ao e-mail ou à página que ele indica." },
];

const DOES = [
  "Lê o formulário da vaga só quando você abre o painel do Farol na página ou começa a fila.",
  "Escreve nos campos o que está no seu perfil e as respostas que você aprovou, e destaca o que falta.",
  "Para antes do Enviar. Depois do seu clique, registra a data, o currículo, as respostas e uma imagem da confirmação.",
];
const NEVER = [
  "Não vê nem guarda senhas: você usa os seus próprios logins, no seu navegador.",
  "Não resolve CAPTCHA, não cria contas e não faz testes no seu lugar.",
  "Não responde perguntas sobre raça, gênero, deficiência, religião ou saúde.",
];

export default async function ExtensionPage() {
  const user = await requireUser();
  const [profiles, activeId] = await Promise.all([listProfiles(user.id), resolveActiveProfileId(user.id, user.activeProfileId)]);
  const profile = profiles.find((p) => p.id === activeId);
  const back = (
    <ButtonLink href="/configuracoes/integracoes" variant="ghost">
      <ArrowLeft aria-hidden /> Integrações
    </ButtonLink>
  );
  if (!profile)
    return (
      <>
        <PageHeader eyebrow="Integrações" title="Extensão do navegador" actions={back} />
        <div className="surface">
          <EmptyState
            icon={<Puzzle />}
            title="Primeiro, crie um perfil"
            description="A extensão preenche os formulários com os dados de uma pessoa."
            action={
              <ButtonLink href="/perfis/novo" variant="accent">
                Criar perfil
              </ButtonLink>
            }
          />
        </div>
      </>
    );

  const now = new Date();
  const [connections, consented, blocked] = await Promise.all([listConnections(profile.id), hasApplicationConsent(user.id, profile.id, "browser_extension"), minorWithoutGuardian(profile.id)]);

  return (
    <>
      <PageHeader
        eyebrow={`Integrações · ${profile.label}`}
        title="Extensão do navegador"
        description="Preenche o formulário oficial da vaga no seu próprio navegador, com o currículo, a carta e as respostas da candidatura. Você confere e clica em Enviar."
        actions={back}
      />
      <div className="flex max-w-4xl flex-col gap-6">
        <Panel title="Conectar" description={`A conexão vale só para as candidaturas de ${profile.label}: não abre o Farol nem os outros perfis.`}>
          <ExtensionSetup
            key={profile.id}
            profileId={profile.id}
            profileLabel={profile.label}
            latestVersion={EXTENSION_VERSION}
            consented={consented}
            terms={APPLICATION_CONSENTS.browser_extension.terms}
            minorBlocked={blocked}
          />
        </Panel>

        {connections.length ? (
          <Panel title="Navegadores conectados" description={`Até ${CONNECTIONS_MAX} por perfil. Perdeu ou vendeu um computador? Desconecte aqui.`} bodyClassName="p-0">
            <Connections connections={connections} now={now} />
          </Panel>
        ) : null}

        <Panel title="Onde ela preenche" bodyClassName="p-0">
          <dl className="divide-y divide-line">
            {SITES.map((s) => (
              <div key={s.name} className="grid grid-cols-1 gap-x-6 gap-y-0.5 px-5 py-3.5 sm:grid-cols-[220px_minmax(0,1fr)]">
                <dt className="text-[13px] font-medium text-fg">{s.name}</dt>
                <dd className="text-[13px] leading-relaxed text-fg-muted">{s.detail}</dd>
              </div>
            ))}
          </dl>
        </Panel>

        <Panel title="O que ela faz e o que não faz">
          <div className="grid grid-cols-1 gap-x-8 gap-y-3 text-[13px] leading-relaxed text-fg-muted sm:grid-cols-2">
            <ul className="flex flex-col gap-3">
              {DOES.map((t) => (
                <li key={t} className="flex gap-2.5">
                  <Check className="mt-0.5 size-4 shrink-0 text-success" aria-hidden /> <span>{t}</span>
                </li>
              ))}
            </ul>
            <ul className="flex flex-col gap-3">
              {NEVER.map((t) => (
                <li key={t} className="flex gap-2.5">
                  <X className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden /> <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-4 border-t border-line pt-4 text-[13px] leading-relaxed text-fg-muted">
            <span className="font-medium text-fg">Antes do Enviar:</span> alguns sites já recebem o que é preenchido na hora. O Lever lê o currículo assim que ele é
            anexado, o Greenhouse guarda o arquivo e o Ashby salva cada resposta. Preencha só vagas a que você quer se candidatar.
          </p>
        </Panel>
      </div>
    </>
  );
}
