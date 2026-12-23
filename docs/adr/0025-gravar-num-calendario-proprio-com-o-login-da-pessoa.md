# 0025 — O Farol grava num calendário próprio, com um aplicativo de login da própria pessoa

**Situação:** aceita · dezembro de 2026

## Contexto

A assinatura por endereço privado ([ADR 0018](0018-calendario-proprio-e-assinatura-por-endereco-privado.md)) funciona sem login, mas o Google Agenda relê o endereço quando quer. Há relatos de 12 a 24 horas. Para um evento cancelado aparecer logo na agenda da pessoa, o Farol precisa gravar nela, e isso pede OAuth.

O obstáculo registrado no ADR 0018 era o prazo de 7 dias dos tokens de um aplicativo do Google em modo de teste. Em dezembro de 2026, o Google oferece o [modo pessoal](https://support.google.com/cloud/answer/15544987): o aplicativo só funciona na conta de quem o criou, sem verificação e sem esse prazo. A Microsoft não tem equivalente: [registrar um aplicativo](https://learn.microsoft.com/pt-br/entra/identity-platform/quickstart-register-app) exige uma conta do Azure com assinatura ativa.

As permissões também são diferentes. O Google tem uma que alcança [só os calendários criados pelo aplicativo](https://developers.google.com/workspace/calendar/api/auth). Na Microsoft, a menor que grava alcança [todos os calendários da conta](https://learn.microsoft.com/en-us/graph/permissions-reference).

## Decisão

- **Um calendário separado, criado pelo Farol,** com o nome do perfil. Ele nunca escreve no calendário principal da pessoa. No Outlook, em que a permissão permitiria, isso é garantido pelo código e dito na tela e na política.
- **O aplicativo de login é da pessoa, por perfil.** Ela o cadastra uma vez, com o passo a passo na tela, e o segredo fica criptografado. Quem hospeda o Farol para outras pessoas pode definir um aplicativo da instalação por variável de ambiente.
- **OAuth com PKCE.** O que liga a volta do login à ida fica num cookie criptografado, que vale uma vez e por dez minutos. Os tokens ficam criptografados e nunca chegam ao navegador.
- **O banco do Farol sabe o que já foi gravado.** Cada compromisso tem uma linha criada antes do pedido, com um identificador próprio. Se a resposta se perder no caminho, a tentativa seguinte reconhece o que já existe, em vez de duplicar.
- **O que a pessoa faz por lá vale.** Um compromisso que ela apagou não volta. Se ela apagar o calendário, o Farol para, avisa e só cria outro se ela pedir.
- **Só vai o que ainda vem.** O que passou fica no calendário como histórico. As observações pessoais nunca vão, e as entrevistas e tarefas, só com a opção marcada.
- **A assinatura por endereço continua,** como caminho sem cadastro. É a indicada no Outlook para quem não tem conta do Azure.

## Consequências

- Uma mudança feita no Farol chega à agenda em segundos. Uma mudança vinda da fonte do evento chega na rodada do agendador, a cada 30 minutos.
- Conectar o Google exige criar um projeto no Google Cloud, o que leva alguns minutos. O uso da API é [gratuito](https://developers.google.com/workspace/calendar/api/guides/quota) nesse volume.
- Conectar o Outlook pede uma conta do Azure, que a maioria das pessoas não tem. A tela diz isso antes de começar.
- O Farol passa a guardar uma autorização de acesso a uma conta externa. Ela serve só para o calendário, pode ser retirada no Farol, no Google ou na Microsoft, e desconectar a apaga.
- Quem assina o calendário e também conecta a conta vê cada evento duas vezes. A tela avisa.
- Os testes usam contas de mentira, que conferem as regras escritas na documentação. Falta testar com uma conta real de cada serviço.
