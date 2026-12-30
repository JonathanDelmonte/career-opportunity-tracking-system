# 0010 — Alertas de vagas por e-mail com Apps Script na conta da pessoa

**Situação:** aceita · dezembro de 2026

## Contexto

LinkedIn, Indeed, Glassdoor e Gupy não têm API pública de busca para candidatos, e seus termos proíbem leitura automatizada ([06 — Fontes e integrações](../06-fontes-e-integracoes.md#vagas-sem-acesso-viável)). Mas essas plataformas enviam alertas de vagas por e-mail a quem os configura. Usar esses alertas exige ler a caixa de e-mail da pessoa.

Ler o Gmail pela API exige OAuth com escopos restritos (`gmail.readonly`). Para um app de uso pessoal sem verificação do Google:

- em modo de teste, os tokens de atualização expiram em 7 dias, e a pessoa teria de autorizar de novo toda semana;
- a verificação dos escopos restritos para uso público exige uma avaliação de segurança, fora do alcance de um projeto pessoal;
- o Farol passaria a guardar um token com acesso a toda a caixa de e-mail.

## Decisão

- Um **Google Apps Script** gerado pelo Farol roda na conta Google da própria pessoa. A cada 15 minutos, ele procura os alertas de remetentes conhecidos (LinkedIn, Indeed, Glassdoor, Gupy, Catho, InfoJobs, Vagas.com) dos últimos 3 dias e envia só esses e-mails para `/api/v1/alertas/email`. A lista de remetentes fica visível no topo do script, e a pessoa pode editá-la.
- O script **confere o endereço de quem mandou cada mensagem**. A busca do Gmail devolve conversas inteiras, com as respostas e os encaminhamentos da pessoa; a primeira versão do script os enviava também (corrigido em 30/12/2026).
- Cada envio diz a **versão do script**. O Farol não consegue atualizar o que está na conta da pessoa: quando a versão é antiga, a tela pede a troca.
- O envio leva um **token por perfil** (`farol_alerta_` seguido de 256 bits aleatórios). O Farol guarda só o resumo SHA-256 e os 4 últimos caracteres. O token aparece uma vez, dentro do script, e pode ser trocado ou revogado a qualquer momento.
- O Farol **extrai as vagas e descarta o e-mail**: guarda a URL canônica, o título e o resumo que o alerta traz. Os e-mails sem vaga reconhecida só aumentam um contador.
- O recebimento exige um **consentimento por perfil** (`email_alerts`). Perfis de adolescentes precisam antes da autorização do responsável.
- Limites: 2,5 MB por e-mail e 300 e-mails por dia por perfil.

## Consequências

- O Farol nunca tem acesso à caixa de e-mail nem guarda credenciais do Google. Quem dá a permissão ao script é a própria pessoa, dentro da conta dela, e ela pode removê-la no Google.
- Na instalação, o Google mostra o aviso "O Google não verificou este app", porque o script não passou pela verificação. A tela de instalação explica o aviso.
- As cotas gratuitas do Apps Script (90 minutos por dia de gatilhos, 20.000 leituras de e-mail e 20.000 requisições externas por dia) ficam muito acima do uso típico.
- O script precisa de um Farol publicado na internet: com o Farol só no computador, o Google não alcança o endereço.
- Se o formato dos e-mails de uma plataforma mudar, os links continuam reconhecidos pelo endereço da vaga. O título pode faltar, e a vaga aparece como "Vaga no ... (o alerta não trouxe o título)".
- Outros provedores de e-mail (Outlook) precisariam de um mecanismo equivalente, ainda não implementado.
