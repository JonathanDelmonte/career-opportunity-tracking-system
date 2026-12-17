# 0007 — IA com vários provedores e chaves de cada conta

**Situação:** proposta, para a Fase 3 · dezembro de 2026

## Contexto

O pedido quer vários provedores de IA, roteamento, alternativa automática e controle de consumo, e lembra que assinaturas de chat não dão créditos de API. Os níveis gratuitos de alguns provedores podem usar o conteúdo enviado para treinar modelos, o que não combina com dados de currículo.

## Decisão

- Uma interface única (`AIProvider`), com adaptadores por provedor. Anthropic primeiro, depois OpenAI, Gemini (somente pago) e OpenRouter.
- Cada conta cadastra as próprias chaves, guardadas com a chave de campos e contexto próprio, nunca devolvidas ao navegador.
- Roteamento por tipo de tarefa; alternativa para outro provedor e, sem nenhum disponível, fila.
- Registro de tokens e custo por chamada; limite mensal por conta.
- Consentimento específico antes do primeiro envio de dados à IA.
- Verificação de fidelidade: o resultado não pode citar experiência, competência ou certificado ausente do perfil.

## Consequências

- O custo fica com quem usa, e a instalação não precisa de uma chave central.
- Provedores sem credencial aparecem como não configurados.
- Trocar de provedor não muda os módulos de compatibilidade e personalização.
