# 0027 — A IA ganha provedores com cota gratuita e aceita um modelo no computador da pessoa

**Situação:** aceita · dezembro de 2026

## Contexto

A [ADR 0007](0007-ia-multiprovedor-com-chaves-do-usuario.md) definiu a IA com vários provedores e a chave de cada conta. Na prática, só um deles era gratuito e sem cartão: o Groq. No modelo mais capaz, o plano gratuito dele dá cerca de 100 pedidos por dia e 8 mil tokens por minuto, e um currículo longo pode não caber.

O pedido do projeto quer mais opções gratuitas ou abertas, a possibilidade de usar um modelo local, prioridades definidas pela pessoa e uma sequência clara: acabou a cota de um, tenta outro; ninguém pode atender, a tarefa espera na fila.

As condições de cada serviço foram lidas em 23/12/2026:

| Serviço | O que oferece | Decisão |
| --- | --- | --- |
| Cloudflare Workers AI | [10 mil neurônios por dia sem custo](https://developers.cloudflare.com/workers-ai/platform/pricing/); [não treina com o conteúdo nem o guarda](https://developers.cloudflare.com/workers-ai/platform/data-usage/), salvo exceções de segurança e da lei | Entra |
| Vercel AI Gateway | [US$ 5 por mês em créditos](https://vercel.com/docs/ai-gateway/pricing) para parte dos modelos; dá para [exigir provedores que não treinam](https://vercel.com/docs/ai-gateway/capabilities/disallow-prompt-training) | Entra |
| Modelo local ou servidor próprio | Ollama, LM Studio, llama.cpp e vLLM falam o [formato da OpenAI](https://docs.ollama.com/api/openai-compatibility) | Entra |
| Gemini direto | O nível gratuito usa o conteúdo, com revisão humana, e exige 18 anos ([termos](https://aistudio.google.com/docs/terms)) | Continua fora |
| Mistral | O modo gratuito não inclui a API e pode treinar com o conteúdo | Fora |
| Cerebras | Só um período de avaliação | Fora |
| GitHub Models | Encerrado em 30/07/2026 | Fora |

## Decisão

- **Cloudflare e Vercel entram como os outros,** com a chave da própria conta, conferida antes de salvar. Na Vercel, todo pedido exige provedores que não treinam com o conteúdo. A lista de modelos vem ao vivo e só mostra os que têm um provedor assim.
- **O servidor próprio é uma opção só,** e não uma por programa. Cada servidor aceita uma parte do formato da OpenAI. Por isso, ao salvar, o Farol faz um pedido curto de verdade, descobre como pedir JSON e mede o contexto do modelo. Quem não aceita formato nenhum recebe o esquema por escrito, e a resposta é conferida do mesmo jeito.
- **Endereço interno só com liberação de quem administra.** O servidor do Farol é quem faz a chamada. Se qualquer conta pudesse apontá-lo para a rede interna, isso seria uma brecha (SSRF). Endereços públicos exigem HTTPS. Os internos só valem se estiverem em `AI_LOCAL_HOSTS`.
- **A chave de um servidor só vai para aquele servidor.** Trocar o endereço exige digitar a chave de novo.
- **A pessoa define a ordem e pode pausar.** A mesma lista ordena todas as tarefas, e um tipo de tarefa ainda pode ter uma escolha própria.
- **Cota esgotada tira o provedor da vez até ela voltar,** com a hora na tela. O Farol não gasta chamadas para descobrir de novo que ela acabou.
- **Esperar é diferente de falhar.** Se nenhum provedor chegou a trabalhar no pedido (sem cota, servidor desligado), a tarefa espera até dois dias e isso não conta como tentativa. Falhas em que o provedor trabalhou, e pode ter cobrado, continuam limitadas a cinco.
- **Um modelo local lento tem tempo para terminar.** Fora da Vercel, cada execução pode durar 15 minutos. Se houver outro provedor na rota, o servidor próprio deixa tempo para ele.

## Consequências

- Dá para somar as cotas gratuitas: com Groq e Cloudflare, um cobre o outro. A Cloudflare rende cerca de 30 análises por dia no GPT-OSS 120B e 80 no Gemma 4 ([contas](../07-custos.md#planos-gratuitos)).
- O Farol publicado na internet não alcança a rede da casa. Um modelo local serve a quem roda o Farol no próprio computador ou expõe o modelo por HTTPS com chave. O Ollama não tem chave, e a tela avisa para não o expor.
- Uma saída futura para quem usa o Farol publicado é um programa no computador da pessoa que busca as tarefas, como o script do Gmail já faz. Ficou fora desta fase, porque exige instalar e manter mais um programa.
- A Vercel não informa pela API quais modelos entram nos créditos gratuitos. A tela diz isso e aponta a [lista dela](https://vercel.com/ai-gateway/models?freeTier=true). O custo é calculado pelo preço do provedor mais caro que não treina, para o limite do mês errar para mais.
- A contagem do uso de hoje é a do Farol. Quem usa a mesma chave em outro programa vê a cota acabar antes.
- Os modelos padrão da Anthropic passaram para o Opus 5.6 e o Sonnet 5.6, pelo mesmo preço dos anteriores. Quem escolheu a versão 5.5 continua com ela.
- Os testes usam serviços de mentira que seguem a documentação de cada um. Falta testar com uma conta real de cada provedor novo e com um modelo local de verdade.
