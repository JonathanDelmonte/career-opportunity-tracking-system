# 0007 — IA com vários provedores e chaves de cada conta

**Situação:** aceita, implementada na Fase 3 e ampliada pela [ADR 0027](0027-provedores-novos-e-modelo-local.md) · dezembro de 2026

## Contexto

O pedido quer vários provedores de IA, roteamento, alternativa automática e controle de consumo, e lembra que assinaturas de chat não dão créditos de API. Os níveis gratuitos de alguns provedores podem usar o conteúdo enviado para treinar modelos, o que não combina com dados de currículo. Para uso pessoal, a plataforma precisa funcionar sem gasto.

## Decisão

- **Adaptadores:** uma interface única de adaptador (`ProviderAdapter`, em `src/modules/ai/adapters`), com dois adaptadores:
  - Anthropic, pelo SDK oficial;
  - Chat Completions, para OpenAI, Groq e OpenRouter, com resposta estruturada em modo estrito.
- **Provedores aceitos:** Groq (plano gratuito sem cartão), OpenRouter, Anthropic e OpenAI.
  - **Gemini direto ficou de fora:** o nível gratuito do Google pode usar o conteúdo para melhorar os produtos, com revisão humana. Os modelos Gemini continuam acessíveis pelo OpenRouter, que só encaminha a provedores que não guardam os dados (`data_collection: deny`).
  - **Modelos locais (Ollama) ficaram para depois:** exigem um computador ligado e não rodam na hospedagem gratuita.
- **Chaves:** cada conta cadastra as próprias chaves, conferidas com o provedor antes de serem salvas. Elas ficam criptografadas com a chave de campos e contexto próprio e nunca voltam ao navegador.
- **Rotas e alternativa:** cada tipo de tarefa tem uma rota de até três opções. Se um provedor falhar, a próxima opção é tentada. Se todos falharem por algo passageiro, a tarefa vai para a fila (`AiTask`), com reserva de tempo no banco, sem Redis.
- **Custo:** cada chamada é registrada (`AiCall`) com provedor, modelo, tokens e custo.
  - O limite mensal por conta reserva o pior caso antes de cada chamada paga, numa transação com trava por conta.
  - Planos gratuitos declarados custam zero.
- **Recusas na Anthropic:** com Opus 5.5 e Sonnet 5.5, a alternativa automática do servidor (`fallbacks: "default"`) fica ligada. O limite de gasto conta as duas tentativas.
- **Consentimento:** um consentimento específico por perfil (`ai_processing`) é exigido antes do primeiro envio. Num perfil de menor, também é exigida a autorização do responsável.
- **Minimização:** a IA recebe só um resumo profissional do perfil, sem nome, contato, endereço, documentos, data de nascimento, cidade nem nacionalidades.
- **Fidelidade:** a IA lê e aponta evidências, e o código decide a nota e confere o texto ([ADR 0012](0012-ia-le-e-o-codigo-decide.md)).

## Consequências

- O custo fica com quem usa, e a instalação não precisa de uma chave central. Dá para começar sem gastar nada com o Groq e trocar só a chave depois.
- Provedores sem credencial aparecem como não configurados, e as telas de IA mostram como começar.
- Trocar de provedor não muda a análise nem a personalização: o formato da resposta é o mesmo em todos.
- No plano gratuito do Groq (8 mil tokens por minuto), currículos e cartas de perfis longos podem não caber e seguem para a próxima opção da rota.
