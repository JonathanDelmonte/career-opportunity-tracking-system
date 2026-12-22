# 0015 — Candidaturas por e-mail saem do Gmail da pessoa, por um script dela

**Situação:** aceita · dezembro de 2026

## Contexto

Parte das vagas, principalmente em empresas pequenas, pede o currículo por e-mail. O e-mail precisa sair do endereço da pessoa, para a empresa responder a ela. As opções eram:

- **Serviço de e-mail transacional:** o remetente seria o domínio do Farol, e não a pessoa. Exige domínio próprio e cai mais em spam.
- **Gmail por OAuth** (`gmail.send`): em modo de teste, a autorização expira em 7 dias; para uso público, o Google exige verificação do aplicativo. O Farol passaria a guardar um token da conta.
- **Senha de app (SMTP):** o Farol guardaria uma senha que dá acesso à caixa inteira.
- **Apps Script na conta da pessoa,** como nos alertas de vagas ([ADR 0010](0010-alertas-por-email-com-apps-script.md)), desta vez para enviar.

## Decisão

- O Farol gera um **Google Apps Script** que a pessoa instala na própria conta e publica como App da Web. Ele usa só `MailApp.sendEmail`, cuja permissão é a de enviar e-mails: o script não consegue ler a caixa de entrada.
- O endereço de um App da Web é público. Por isso, **cada pedido é assinado** (HMAC-SHA256) com um segredo que só o script e o Farol conhecem, e vale por 10 minutos. Sem a assinatura, o script não faz nada.
- **Cada envio tem um número.** O script anota o que já saiu e, diante de um pedido repetido, confirma sem mandar de novo.
- O destinatário, o assunto e o texto são os que a pessoa vê e aprova na tela. O currículo aprovado vai anexado em PDF, e a resposta da empresa chega no e-mail de contato do perfil.
- O endereço de candidatura sai do texto do anúncio por regras conservadoras: precisa estar junto de um pedido de currículo, e caixas de privacidade, acessibilidade ou suporte nunca valem.
- Envio só com um **consentimento por perfil** (`email_sending`). Revogar apaga o segredo e cancela os e-mails que ainda não saíram.

## Consequências

- O Farol não tem acesso à conta do Google e não guarda senha nem token dela. A pessoa pode arquivar a implantação do script a qualquer momento.
- Quem chama é o Farol. Por isso funciona também com o Farol só no computador, ao contrário dos alertas.
- A instalação tem mais passos que um botão "Entrar com o Google" e mostra o aviso de aplicativo não verificado. A tela explica cada passo e confere a conexão no fim.
- O limite é o do Google: 100 destinatários por dia em contas pessoais. Os limites do Farol são bem menores.
- Se a resposta do Google se perder, o Farol repete o pedido uma vez, com o mesmo número. Se ainda assim não houver confirmação, o envio fica como incerto, e a pessoa confere na pasta Enviados.
- Quem não instala o script não fica sem saída: o Farol abre o e-mail pronto no Gmail, a pessoa anexa o currículo, envia e marca "Já enviei".
- Contas de outros provedores (Outlook, por exemplo) precisariam de um mecanismo próprio, ainda não implementado.
