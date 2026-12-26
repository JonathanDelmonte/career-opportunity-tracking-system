# 07 — Custos de operação

Preços verificados em dezembro de 2026, em dólar ou euro, sem impostos. Confirme na página de cada serviço antes de contratar.

## Premissas do uso pessoal

- Poucas contas e poucos perfis.
- O banco deve ficar abaixo de 500 MB por anos: perfis, currículos, versões e auditoria são texto.
- Os arquivos (certificados, históricos, currículos importados e o que foi enviado em cada candidatura) somam dezenas a algumas centenas de MB. O limite é de 500 MB por conta em servidor próprio e de 100 MB por conta quando os arquivos ficam no banco (cenário A).
- A IA faz algumas centenas de análises por mês e algumas dezenas de currículos e cartas.

## Hospedagem: três cenários

### A. Pessoal e gratuito: US$ 0 por mês

| Peça | Serviço | Limites do plano gratuito |
| --- | --- | --- |
| Aplicação | Vercel Hobby | Só uso pessoal e **não comercial**. Se passar dos limites, o recurso fica pausado até o próximo ciclo de 30 dias |
| Banco | Neon Free | 1 GB por projeto, 100 horas de computação (CU-hora) por projeto por mês, desligamento automático após 5 minutos sem uso (a primeira consulta depois disso é mais lenta) |
| Banco (alternativa) | Supabase Free | 500 MB por projeto, 2 projetos ativos, **pausa após 1 semana sem uso** |
| Arquivos | No próprio banco (Neon) | Entram no 1 GB do banco: até 4 MB por arquivo e 100 MB por conta |
| Arquivos (opção futura) | Cloudflare R2 | 10 GB-mês grátis e saída de dados sempre gratuita, para quando os arquivos não couberem no banco |

**Pronto no código:** o build, as migrações e o armazenamento de arquivos no banco para a Vercel. O passo a passo está em [10 — Implantação gratuita](10-implantacao-gratuita.md). As buscas automáticas e os e-mails aprovados saem pelo agendador da própria Vercel, a cada 30 minutos, sem custo. **Pendente:** o driver para R2, que só será necessário se os arquivos crescerem.

### B. Produto comercial: cerca de US$ 27 a 45 por mês, mais IA

| Peça | Serviço | Preço |
| --- | --- | --- |
| Aplicação | Vercel Pro | Cerca de US$ 20 por mês por assento, com US$ 20 de crédito de uso mensal; assentos adicionais a US$ 20 |
| Banco | Neon Launch | Pago por uso, sem mínimo: US$ 0,106 por CU-hora e US$ 0,35 por GB-mês. Exemplo: 0,25 CU durante 8 h por dia mais 1 GB dá cerca de US$ 7 por mês |
| Banco (alternativa) | Supabase Pro | A partir de US$ 25 por mês, com 8 GB de disco por projeto e sem pausa |
| Arquivos | Cloudflare R2 | US$ 0,015 por GB-mês acima de 10 GB; saída gratuita |

Para vender, somam-se também e-mail transacional, domínio próprio e um meio de cobrança. Entre as fontes de vagas, a Adzuna exige licença comercial, a Arbeitnow, um acordo, e a ONU, autorização. Sem isso, elas precisam ser desligadas ([06 — Fontes](06-fontes-e-integracoes.md#vagas-fontes-conectadas-fases-2-e-7)).

### C. Servidor próprio (VPS com Docker): cerca de € 6 por mês

Tudo numa máquina só: aplicação, PostgreSQL e arquivos em disco. O driver de armazenamento atual já funciona aqui. Exemplo: Hetzner CX23, a VPS de entrada, por cerca de € 5,49 por mês sem IPv4 ou € 5,99 com IPv4, já com o reajuste de junho de 2026. Há relatos de falta de estoque desse plano; confira no painel da Hetzner. Permite uso comercial.

**Pendente:** arquivos `Dockerfile` e `docker-compose`, proxy com HTTPS (ex.: Caddy), backups automáticos e atualizações do sistema, que ficam por conta de quem administra.

### Comparação

| | A. Gratuito | B. Comercial | C. VPS |
| --- | --- | --- | --- |
| Custo mensal | US$ 0 | ~US$ 27–45 | ~€ 6 |
| Uso comercial | Não | Sim | Sim |
| Manutenção | Mínima | Mínima | Sistema, backups e atualizações |
| Falta no código | Nada para começar | Driver S3/R2 (recomendado) | Docker e implantação |

**Recomendação para agora:** o cenário A, para uso pessoal, com Neon em vez de Supabase, porque o Supabase pausa o projeto após uma semana sem uso. O mesmo código migra para B ou C quando o Farol virar produto.

**Transferência de dados:** o plano gratuito da Neon inclui 5 GB de transferência por mês, somando tudo o que sai do banco: telas, buscas, downloads e backups. O que mais pesa são as buscas automáticas. Três operações de vagas a cada 30 minutos leem cerca de 0,3 GB por mês, porque cada rodada avalia só as vagas que mudaram ([ADR 0028](adr/0028-ler-so-o-que-mudou-e-so-o-que-aparece.md)). Com os arquivos no banco, cada documento baixado também conta.

## Candidaturas

- **Extensão do navegador:** gratuita. Instalada sem a loja, não tem taxa nenhuma. Publicar na Chrome Web Store exige uma conta de desenvolvedor, com taxa única.
- **Envio pelo Gmail:** gratuito. O Google Apps Script permite 100 destinatários por dia em contas pessoais.
- **Respostas das empresas:** gratuito. O script do Gmail usa poucos segundos por execução, a cada 15 minutos, dentro dos [90 minutos diários do Apps Script](https://developers.google.com/apps-script/guides/services/quotas). No Outlook, o Farol não usa nenhum serviço pago, mas registrar o aplicativo exige uma conta do Azure.
- **Espaço:** cada candidatura guarda o currículo e a carta em PDF (dezenas de KB cada um) e, com a extensão, uma imagem da confirmação (até 0,9 MB). O mesmo currículo enviado a várias vagas é guardado uma vez. Tudo entra na cota da conta (100 MB no cenário A), e excluir uma candidatura libera o espaço dela.
- **IA:** uma candidatura completa usa até quatro pedidos: a análise da vaga, o currículo, a carta e as perguntas abertas do formulário, até 20 numa chamada só. Os custos estão na tabela abaixo. O modo automático começa com um teto de 5 candidaturas por dia, para o gasto não surpreender.

## Eventos e calendário

- **Fontes de eventos:** gratuitas e sem chave.
- **Calendário, lembretes e assinatura em outros aplicativos:** gratuitos.
- **Gravação no Google Agenda:** gratuita. A API do Google Agenda [não gera cobrança](https://developers.google.com/workspace/calendar/api/guides/quota) no nível padrão, e o projeto no Google Cloud não pede cartão para isso.
- **Gravação no Outlook:** o Farol não usa nenhum serviço pago, mas registrar o aplicativo [exige uma conta do Azure com assinatura ativa](https://learn.microsoft.com/pt-br/entra/identity-platform/quickstart-register-app).
- **Busca na web (opcional):** a Tavily dá [1.000 créditos por mês](https://docs.tavily.com/documentation/api-credits), sem cartão, e cada busca gasta 1. O limite padrão do Farol é de 30 buscas por dia, o que cabe no mês gratuito. Uma operação que usa a web faz no máximo uma busca por dia.
- **IA nas páginas da web (opcional):** até 5 páginas por busca. Com o Groq gratuito, nada. O custo de cada página com outros modelos está na tabela abaixo.
- **Produto pago:** o [developers.events](https://creativecommons.org/licenses/by-nc/4.0/deed.pt-br) não permite uso comercial, e o Sebrae e a Agenda Tech Brasil exigem autorização. Para vender o Farol, é preciso pedir essas autorizações ou desligar as três fontes (ver [06](06-fontes-e-integracoes.md#eventos-fase-5)).

## Avisos fora do Farol

- **Celular, computador e Telegram:** gratuitos, sem cadastro em serviço pago.
- **E-mail:** gratuito, pelo Gmail da pessoa, dentro dos mesmos 100 destinatários por dia das candidaturas. O modo padrão gasta um e-mail por dia, mais os urgentes.
- **WhatsApp:** fora, porque a Meta cobra por mensagem entregue (ver [06](06-fontes-e-integracoes.md#avisos-fora-do-farol-fase-7)).

## Inteligência de mercado

- **Fontes:** todas gratuitas e sem chave.
- **Espaço no banco:** cerca de 4 MB, com índices, para os 14 mil números. Cada relatório guarda algumas dezenas de KB.
- **Transferência:** uma tela lê até 0,5 MB do banco na primeira vez. Depois, os números ficam na memória do servidor até alguma fonte mudar.
- **IA (opcional):** a leitura de um relatório é um pedido só. O custo está na tabela abaixo.
- **Produto pago:** as licenças das fontes de mercado permitem uso comercial, com o crédito de cada uma, que o Farol já mostra. As contas feitas sobre a pesquisa do Stack Overflow precisam continuar sob a licença ODbL. A Adzuna, que fica fora desses números, exige licença comercial para continuar nas buscas (ver [06](06-fontes-e-integracoes.md#vagas-fontes-conectadas-fases-2-e-7)).

## Inteligência artificial

Cada conta paga a IA com a própria chave, direto ao provedor. O Farol não cobra nada por isso. Dá para começar sem gastar com os planos gratuitos do Groq e da Cloudflare, que se revezam, ou com um modelo no próprio computador.

### Preços por milhão de tokens

| Provedor e modelo | Entrada | Saída |
| --- | --- | --- |
| Claude Opus 5.6 (padrão da Anthropic) e Opus 5.5 | US$ 4 | US$ 20 |
| Claude Sonnet 5.6 e Sonnet 5.5 | US$ 2 | US$ 10 |
| Claude Haiku 5.5 (prompts de até 100 mil tokens) | US$ 0,10 | US$ 0,50 |
| GPT-6.3 Astra | US$ 8 | US$ 40 |
| GPT-6.2 Sol (padrão da OpenAI) | US$ 2 | US$ 10 |
| GPT-6.1 Terra | US$ 1 | US$ 5 |
| GPT-6 Luna | US$ 0,10 | US$ 0,50 |
| Groq GPT-OSS 120B, plano pago | US$ 0,33 | US$ 0,71 |
| Cloudflare GPT-OSS 120B, plano Workers Paid | US$ 0,35 | US$ 0,75 |
| Cloudflare Gemma 4 26B, plano Workers Paid | US$ 0,10 | US$ 0,30 |
| Groq e Cloudflare, plano gratuito | US$ 0 | US$ 0 |

No OpenRouter e na Vercel, vale o preço do modelo escolhido. No OpenRouter, os modelos com final `:free` não cobram. Na Vercel, o Farol conta o preço do provedor mais caro entre os que não treinam com o conteúdo, para o limite do mês errar para mais. Num servidor próprio, o custo é zero ou o preço que a pessoa informar.

### Custo estimado por tarefa

A estimativa usa o consumo típico de cada tarefa, o mesmo que a tela de provedores mostra. A saída inclui o raciocínio do modelo, que é cobrado como saída.

| Tarefa | Tokens (entrada / saída) | Opus 5.6 | Sonnet 5.6 ou GPT-6.2 Sol | Haiku 5.5 ou GPT-6 Luna | Groq pago | Groq ou Cloudflare gratuitos |
| --- | --- | --- | --- | --- | --- | --- |
| Análise de compatibilidade | 4.000 / 3.000 | US$ 0,076 | US$ 0,038 | US$ 0,0019 | US$ 0,0034 | US$ 0 |
| Currículo personalizado ou carta | 7.000 / 5.000 | US$ 0,128 | US$ 0,064 | US$ 0,0032 | US$ 0,0059 | US$ 0 |
| Termos de busca | 1.500 / 1.500 | US$ 0,036 | US$ 0,018 | US$ 0,0009 | US$ 0,0016 | US$ 0 |
| Resposta do banco ou perguntas de um formulário | 3.500 / 1.500 | US$ 0,044 | US$ 0,022 | US$ 0,0011 | US$ 0,0022 | US$ 0 |
| Leitura de uma página de eventos | 4.000 / 1.000 | US$ 0,036 | US$ 0,018 | US$ 0,0009 | US$ 0,0020 | US$ 0 |
| Leitura de um relatório de mercado | 4.500 / 1.500 | US$ 0,048 | US$ 0,024 | US$ 0,0012 | US$ 0,0026 | US$ 0 |

O custo real de cada chamada fica registrado e aparece na página Consumo de IA (Configurações › Provedores de IA › Ver chamadas).

### Exemplo mensal

Com 300 análises, 60 currículos ou cartas, 10 sugestões de termos e 30 respostas por mês:

| Modelo | Custo por mês |
| --- | --- |
| Claude Opus 5.6 | ≈ US$ 32,16 |
| Claude Sonnet 5.6 ou GPT-6.2 Sol | ≈ US$ 16,08 |
| GPT-6.1 Terra | ≈ US$ 8,04 |
| Cloudflare GPT-OSS 120B, plano Workers Paid | ≈ US$ 1,55, menos a cota gratuita de cada dia |
| Groq GPT-OSS 120B, plano pago | ≈ US$ 1,47 |
| Claude Haiku 5.5 ou GPT-6 Luna | ≈ US$ 0,80 |
| Groq ou Cloudflare, plano gratuito | US$ 0, dentro dos limites de cada plano |

Uma rota econômica usa um modelo barato (ou os planos gratuitos) nas análises e um modelo mais capaz só nos documentos. A rota de cada tipo de tarefa é escolhida em Configurações › Provedores de IA.

Uma candidatura completa (análise, currículo, carta e perguntas do formulário) custa, por essa estimativa, cerca de US$ 0,38 no Opus 5.6, US$ 0,19 no Sonnet 5.6 ou no GPT-6.2 Sol, US$ 0,009 no Haiku 5.5 ou no GPT-6 Luna e nada nos planos gratuitos.

### Limite de gasto

- O limite mensal por conta começa em US$ 5 e vai de zero (só planos gratuitos) a US$ 500.
- Antes de cada chamada paga, o Farol reserva o pior caso. Com isso, o limite nunca é ultrapassado, mesmo com várias tarefas ao mesmo tempo.
- Chamadas em plano gratuito declarado custam zero e não contam no limite.
- Na Anthropic, a alternativa automática para recusas (Opus e Sonnet 5.5 e 5.6) cobra a tentativa recusada e a da alternativa. A reserva já conta as duas.

### Planos gratuitos

| Provedor | Limite | Observação |
| --- | --- | --- |
| Groq | No GPT-OSS 120B: 8 mil tokens por minuto e cerca de 100 pedidos por dia | Sem cartão. Currículos e cartas de perfis longos podem passar do limite por minuto; nesse caso, o Farol usa a próxima opção da rota |
| Cloudflare Workers AI | 10 mil neurônios por dia, renovados à meia-noite em UTC (21h em Brasília), e 300 pedidos por minuto | A tabela seguinte mostra quanto isso rende. Acabou a cota, só o plano Workers Paid continua |
| OpenRouter, modelos `:free` | 20 pedidos por minuto e 50 por dia; 1.000 por dia depois de comprar US$ 10 em créditos | O Farol só aceita provedores que não guardam os dados, o que pode deixar alguns modelos gratuitos de fora |
| Vercel AI Gateway | US$ 5 por mês em créditos | Só para parte dos modelos, e a Vercel não informa quais pela API ([lista dela](https://vercel.com/ai-gateway/models?freeTier=true)). Ela pode pedir uma forma de pagamento cadastrada. Quem compra créditos perde os gratuitos |
| Modelo no computador da pessoa | O do computador | Sem custo por uso, fora a energia |

**Quanto rende a cota diária da Cloudflare,** pelo consumo típico de cada tarefa:

| Modelo | Análises por dia | Currículos ou cartas por dia |
| --- | --- | --- |
| GPT-OSS 120B (padrão) | 30 | 17 |
| Gemma 4 26B | 84 | 49 |
| GLM 4.7 Flash | 76 | 45 |
| Llama 3.3 70B | 13 | 8 |

O nível gratuito do Gemini (API direta) pode usar o conteúdo enviado para melhorar os produtos do Google, e por isso não serve para dados de currículo. O da Mistral não inclui a API (ver [06](06-fontes-e-integracoes.md#provedores-de-ia-fases-3-e-7)). Assinaturas de chat não incluem créditos de API.

## Fontes

- Supabase: [supabase.com/pricing](https://supabase.com/pricing)
- Neon: [neon.com/pricing](https://neon.com/pricing), [planos](https://neon.com/docs/introduction/plans) e [plano gratuito](https://neon.com/docs/introduction/free-plan)
- Vercel: [vercel.com/pricing](https://vercel.com/pricing), [uso justo](https://vercel.com/docs/limits/fair-use-guidelines) e [limites das funções](https://vercel.com/docs/functions/limitations)
- Cloudflare R2: [preços](https://developers.cloudflare.com/r2/pricing/)
- Hetzner: [reajuste de preços](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/)
- Anthropic: [preços da API](https://www.anthropic.com/pricing)
- OpenAI: [preços da API](https://openai.com/api/pricing/)
- Groq: [modelos e preços](https://console.groq.com/docs/models) e [limites](https://console.groq.com/docs/rate-limits)
- OpenRouter: [modelos e preços](https://openrouter.ai/models) e [limites](https://openrouter.ai/docs/api_reference/limits)
- Cloudflare Workers AI: [preços e cota gratuita](https://developers.cloudflare.com/workers-ai/platform/pricing/) e [limites](https://developers.cloudflare.com/workers-ai/platform/limits/)
- Vercel AI Gateway: [preços e créditos](https://vercel.com/docs/ai-gateway/pricing)
- Gemini API: [termos adicionais](https://aistudio.google.com/docs/terms)
- Google Apps Script: [cotas](https://developers.google.com/apps-script/guides/services/quotas)
- Tavily: [créditos e planos](https://docs.tavily.com/documentation/api-credits)
