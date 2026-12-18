# 07 — Custos de operação

Preços verificados em dezembro de 2026, em dólar ou euro, sem impostos. Confirme na página de cada serviço antes de contratar.

## Premissas do uso pessoal

- Poucas contas e poucos perfis.
- O banco deve ficar abaixo de 500 MB por anos: perfis, currículos, versões e auditoria são texto.
- Os arquivos (certificados, históricos, currículos importados) somam dezenas a algumas centenas de MB. O limite é de 500 MB por conta em servidor próprio e de 100 MB por conta quando os arquivos ficam no banco (cenário A).
- A IA (Fase 3) faz algumas centenas de análises por mês e algumas dezenas de currículos e cartas.

## Hospedagem: três cenários

### A. Pessoal e gratuito: US$ 0 por mês

| Peça | Serviço | Limites do plano gratuito |
| --- | --- | --- |
| Aplicação | Vercel Hobby | Só uso pessoal e **não comercial**. Se passar dos limites, o recurso fica pausado até o próximo ciclo de 30 dias |
| Banco | Neon Free | 1 GB por projeto, 100 horas de computação (CU-hora) por projeto por mês, desligamento automático após 5 minutos sem uso (a primeira consulta depois disso é mais lenta) |
| Banco (alternativa) | Supabase Free | 500 MB por projeto, 2 projetos ativos, **pausa após 1 semana sem uso** |
| Arquivos | No próprio banco (Neon) | Entram no 1 GB do banco: até 4 MB por arquivo e 100 MB por conta |
| Arquivos (opção futura) | Cloudflare R2 | 10 GB-mês grátis e saída de dados sempre gratuita, para quando os arquivos não couberem no banco |

**Pronto no código:** o build, as migrações e o armazenamento de arquivos no banco para a Vercel. O passo a passo está em [10 — Implantação gratuita](10-implantacao-gratuita.md). **Pendente:** as tarefas agendadas das operações (Fase 2) vão depender do agendador da hospedagem; o driver para R2 só será necessário se os arquivos crescerem.

### B. Produto comercial: cerca de US$ 27 a 45 por mês, mais IA

| Peça | Serviço | Preço |
| --- | --- | --- |
| Aplicação | Vercel Pro | Cerca de US$ 20 por mês por assento, com US$ 20 de crédito de uso mensal; assentos adicionais a US$ 20 |
| Banco | Neon Launch | Pago por uso, sem mínimo: US$ 0,106 por CU-hora e US$ 0,35 por GB-mês. Exemplo: 0,25 CU durante 8 h por dia mais 1 GB dá cerca de US$ 7 por mês |
| Banco (alternativa) | Supabase Pro | A partir de US$ 25 por mês, com 8 GB de disco por projeto e sem pausa |
| Arquivos | Cloudflare R2 | US$ 0,015 por GB-mês acima de 10 GB; saída gratuita |

Para vender, somam-se também e-mail transacional, domínio próprio e um meio de cobrança.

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

**Transferência de dados:** o plano gratuito da Neon inclui 5 GB de transferência por mês. Com os arquivos no banco, cada download de documento conta nesse total, o que não pesa no uso pessoal.

## IA (Fase 3)

Preços da Anthropic por milhão de tokens: Claude Haiku 5.5 a US$ 0,10 na entrada e US$ 0,50 na saída (prompts de até 100 mil tokens); Claude Sonnet 5.5 a US$ 2 e US$ 10; Claude Opus 5.5 a US$ 4 e US$ 20.

### Custo estimado por operação

| Operação | Tokens (entrada / saída) | Haiku 5.5 | Sonnet 5.5 | Opus 5.5 |
| --- | --- | --- | --- | --- |
| Análise de compatibilidade | 4.000 / 800 | US$ 0,0008 | US$ 0,016 | US$ 0,032 |
| Currículo personalizado | 6.000 / 2.500 | US$ 0,00185 | US$ 0,037 | US$ 0,074 |
| Carta de apresentação | 5.000 / 1.000 | US$ 0,001 | US$ 0,02 | US$ 0,04 |

As estimativas não incluem os tokens de raciocínio, que são cobrados como saída. No Opus 5.5 o raciocínio não pode ser desligado, só reduzido pelo nível de esforço, então o custo real tende a ser maior.

### Exemplo mensal

Com 300 análises, 30 currículos personalizados e 30 cartas por mês:

| Modelo | Custo por mês |
| --- | --- |
| Haiku 5.5 | ≈ US$ 0,33 |
| Sonnet 5.5 | ≈ US$ 6,51 |
| Opus 5.5 | ≈ US$ 13,02 |

O controle de consumo da Fase 3 terá um limite mensal por conta. A rota sugerida é: modelo barato para a triagem das vagas e modelo mais capaz só para os documentos que a pessoa decidir enviar.

### Níveis gratuitos

Existem níveis gratuitos (Gemini, Groq, OpenRouter, Mistral), com limites baixos. Os do Gemini e do Mistral podem usar o conteúdo enviado para melhorar ou treinar modelos. Por isso não são adequados para dados de currículo (ver [06](06-fontes-e-integracoes.md)). Assinaturas de chat não incluem créditos de API.

## Fontes

- Supabase: [supabase.com/pricing](https://supabase.com/pricing)
- Neon: [neon.com/pricing](https://neon.com/pricing), [planos](https://neon.com/docs/introduction/plans) e [plano gratuito](https://neon.com/docs/introduction/free-plan)
- Vercel: [vercel.com/pricing](https://vercel.com/pricing), [uso justo](https://vercel.com/docs/limits/fair-use-guidelines) e [limites das funções](https://vercel.com/docs/functions/limitations)
- Cloudflare R2: [preços](https://developers.cloudflare.com/r2/pricing/)
- Hetzner: [reajuste de preços](https://docs.hetzner.com/general/infrastructure-and-availability/price-adjustment/)
- Anthropic: [preços da API](https://www.anthropic.com/pricing)
- Gemini API: [termos adicionais](https://ai.google.dev/gemini-api/terms)
