# Documentação técnica do Farol

Esta pasta reúne a análise, as decisões e a operação da plataforma. Cada documento diz o que **já existe no código** e o que está **planejado**. O que ainda não existe aparece marcado como planejado, nunca como pronto.

| Documento | Conteúdo |
| --- | --- |
| [01 — Análise](01-analise.md) | Requisitos, dependências externas, limitações reais e premissas |
| [02 — Arquitetura](02-arquitetura.md) | Monólito modular, camadas, módulos, fontes de vagas, agendador, canais privados, inteligência artificial, candidaturas, eventos e calendário, inteligência de mercado |
| [03 — Banco de dados](03-banco-de-dados.md) | Modelos, relações, índices, campos criptografados, vagas e buscas, IA, candidaturas, eventos, mercado e entidades sugeridas |
| [04 — Segurança e LGPD](04-seguranca-e-lgpd.md) | Autenticação, sessões, criptografia, IA, candidaturas, eventos, mercado, auditoria, direitos do titular e dados de adolescentes |
| [05 — Regras de elegibilidade](05-elegibilidade.md) | Menores de idade no Brasil, cidadania europeia, autorizações de trabalho e escolaridade que a vaga pede |
| [06 — Fontes e integrações](06-fontes-e-integracoes.md) | Fontes de vagas conectadas, alertas por e-mail, registro por link, candidaturas site a site, extensão, envio pelo Gmail, respostas das empresas, fontes de eventos, estatísticas de mercado, pesquisa na web, IA e outros calendários: o que é possível e o que não é |
| [07 — Custos](07-custos.md) | Hospedagem, armazenamento, candidaturas, eventos, mercado e IA, com cenários e estimativas |
| [08 — Roteiro](08-roteiro.md) | Fases 1 a 7 com critérios de aceite |
| [09 — Operação](09-operacao.md) | Variáveis de ambiente, comandos, buscas automáticas, candidaturas, eventos, mercado, backups, rotação de chaves, testes e implantação |
| [10 — Implantação gratuita](10-implantacao-gratuita.md) | Passo a passo para publicar na Vercel com banco Neon, sem custo, para uso pessoal, com buscas automáticas a cada 30 minutos |
| [Relatório da Fase 1](fase-1-relatorio.md) | O que foi entregue, como testar, limitações e próximos passos |
| [Relatório da Fase 2](fase-2-relatorio.md) | Operações, fontes de vagas, agendador, alertas por e-mail: o que foi entregue, como testar, limitações e próximos passos |
| [Relatório da Fase 3](fase-3-relatorio.md) | Inteligência artificial: provedores, análise explicável, currículo por vaga, carta, banco de respostas e consumo; como testar, limitações e próximos passos |
| [Relatório da Fase 4](fase-4-relatorio.md) | Candidaturas: extensão do navegador, envio pelo Gmail, aprovação, modo automático, limites e acompanhamento; como testar, limitações e próximos passos |
| [Relatório da Fase 5](fase-5-relatorio.md) | Eventos: busca, fontes, agendas, calendário, lembretes, aviso de mudanças e assinatura em outros calendários; como testar, limitações e próximos passos |
| [Relatório da Fase 6](fase-6-relatorio.md) | Inteligência de mercado: ranking de países por perfil, profissões, salários, tendências, condições para estrangeiros e relatórios; como testar, limitações e próximos passos |
| [Relatório da Fase 7](fase-7-relatorio.md) | Expansão: fontes novas, pesquisa avulsa, filtros, avisos fora do Farol, Google Agenda e Outlook, respostas das empresas, provedores de IA e desempenho; como testar, limitações e próximos passos |
| [Decisões de arquitetura (ADRs)](adr/README.md) | Registro das decisões e de suas consequências |

Os preços e as condições de serviços externos foram verificados em dezembro de 2026. Eles mudam com frequência: confirme na fonte antes de contratar qualquer serviço.
