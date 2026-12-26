# 01 — Análise dos requisitos

## Objetivo

O Farol encontra, analisa e organiza oportunidades profissionais e educacionais (vagas, estágios, trainee, jovem aprendiz, bolsas, projetos, voluntariado) e eventos de desenvolvimento (workshops, palestras, congressos, feiras, networking). A inteligência artificial entra para avaliar a compatibilidade com cada perfil e preparar documentos, sempre a partir de dados reais. A IA nunca inventa experiências, qualificações, certificados ou competências.

## Usuários e uso previsto

- **Agora:** uso pessoal, com poucas contas. Há perfis de adultos e de adolescentes, por isso as regras para menores fazem parte da base.
- **Arquitetura multiusuário desde o início:** cada conta isola seus dados e pode ter vários perfis independentes. O perfil de um familiar pode ficar na conta do responsável (relação "familiar"), ou cada pessoa pode ter a própria conta.
- **Produto:** o código já separa os dados por conta e tem papéis (administrador e usuário) e cadastro controlado (código de convite `INVITE_CODE` ou `ALLOW_REGISTRATION`). Para vender o produto ainda faltam cobrança, termos de uso, e-mail transacional e hospedagem comercial (ver [07 — Custos](07-custos.md)).

## Requisitos por área

| Área | O que o produto precisa fazer | Fase | Situação |
| --- | --- | --- | --- |
| Contas e acesso | Login seguro, 2FA, sessões, auditoria, consentimento | 1 | Implementado |
| Perfis independentes | Dados pessoais, formação, experiência, competências, idiomas, projetos, certificações, nacionalidades, autorizações de trabalho, preferências e instruções permanentes; idade sempre calculada | 1 | Implementado |
| Currículo principal | Editável, com versões, em vários idiomas, prévia, exportação PDF/DOCX e importação de PDF/DOCX; o principal nunca é alterado automaticamente | 1 | Implementado |
| Documentos | Guardar certificados, históricos e outros arquivos com criptografia | 1 | Implementado |
| Regras de elegibilidade | Menores de idade (legislação brasileira) e cidadania europeia | 1 | Implementado e aplicado a cada vaga encontrada (Fase 2), com a escolaridade pedida (Fase 7) |
| Visão geral e notificações | Painel com indicadores reais e central de notificações interna | 1 | Implementado |
| Operações | Buscas contínuas com filtros, perfil, frequência, limites e histórico próprios | 2 | Implementado |
| Motor de descoberta | Conectores modulares, normalização, deduplicação e histórico de pesquisas | 2 | Implementado |
| IA | Compatibilidade, currículo personalizado, carta de apresentação, vários provedores, alternativa automática e controle de consumo | 3 | Implementado |
| Candidaturas | Modo assistido com extensão do navegador, envio pelo Gmail da pessoa, modo automático com aprovação, limites, histórico e acompanhamento | 4 | Implementado |
| Eventos | Pesquisa por frase ou filtros, categorias, filtros geográficos, operações, calendário, lembretes, aviso de mudanças e ligação com outros calendários | 5 | Implementado |
| Inteligência de mercado | Comparação de países, ranking por perfil, profissões, salários, tendências, condições para estrangeiros e relatórios, com fonte, data e confiança | 6 | Implementado |
| Expansão | Novas fontes de vagas e provedores de IA, pesquisa avulsa, filtros da lista, avisos no celular, no e-mail e no Telegram, gravação no Google Agenda e no Outlook, respostas das empresas por e-mail e desempenho | 7 | Implementado |

O que não existe não aparece na navegação. As telas dizem quando um recurso depende de um cadastro da pessoa ou de uma configuração do servidor.

## Requisitos não funcionais

- **Segurança e LGPD:** autenticação forte, separação dos dados, criptografia, auditoria, exportação e exclusão, consentimento e regras para adolescentes. Detalhes em [04 — Segurança e LGPD](04-seguranca-e-lgpd.md).
- **Idiomas:** a interface é em português do Brasil. Os currículos têm idioma próprio, com rótulos em português, inglês, espanhol, italiano, francês e alemão.
- **Honestidade dos dados:** nenhum indicador mostra dado simulado. Uma integração ausente aparece como indisponível. Uma busca parcial nunca é apresentada como completa.
- **Simplicidade:** um monólito modular, sem microsserviços nem infraestrutura extra na primeira versão (ver [02 — Arquitetura](02-arquitetura.md)).
- **Qualidade:** tipagem estrita, lint sem avisos, testes unitários e de integração automatizados e documentação técnica.

## Dependências externas

| Dependência | Para quê | Situação |
| --- | --- | --- |
| PostgreSQL 14+ | Todos os dados | Obrigatória. Local, Docker, Neon, Supabase ou outro |
| Armazenamento de arquivos | Documentos e currículos importados, sempre criptografados | Disco local em servidor próprio; o próprio banco na Vercel. Armazenamento compatível com S3 (ex.: Cloudflare R2) fica como opção para volumes maiores |
| Provedores de IA | Análise, currículo por vaga, carta, respostas e termos de busca | Opcionais. Cada conta usa as próprias chaves de API (Groq, Cloudflare, OpenRouter, Vercel, Anthropic ou OpenAI) ou um servidor dela, como um modelo no computador. Groq e Cloudflare têm cota gratuita. Assinaturas de chat não dão créditos de API |
| Fontes de vagas e de eventos | Buscas | As de eventos são abertas e não pedem chave. Entre as de vagas, algumas são abertas e outras exigem chave gratuita (ver [06](06-fontes-e-integracoes.md)) |
| Estatísticas públicas (Banco Mundial, OIT, Eurostat, OCDE, IBGE e outras) | Inteligência de mercado | Abertas e sem chave. Cinco delas acompanham o projeto em arquivo, e alguém precisa atualizá-las uma vez por ano (ver [09](09-operacao.md#inteligência-de-mercado)) |
| Tavily | Busca de eventos na web | Opcional. Cada conta usa a própria chave, com 1.000 créditos gratuitos por mês, sem cartão |
| Chrome ou Edge para computador (versão 116 ou mais recente) | Extensão que preenche os formulários de candidatura | Opcional. Sem ela, a pessoa preenche à mão com os textos prontos |
| Conta do Google com Apps Script | Alertas de vagas por e-mail, envio de candidaturas pelo Gmail e reconhecimento das respostas das empresas | Opcional. Três scripts separados, instalados pela própria pessoa, sem senha nem acesso do Farol à conta |
| E-mail transacional | Redefinição de senha por e-mail, alertas | Ainda não configurado; a redefinição é feita pelo administrador (`npm run user:reset`) |
| Conta do Google ou da Microsoft, por OAuth | Gravar os eventos salvos direto no Google Agenda ou no Outlook; reconhecer respostas das empresas no Outlook | Opcional, por perfil e com uma autorização para cada uso. A pessoa cadastra o aplicativo de login dela. Sem isso, o calendário funciona com lembretes próprios e um endereço de assinatura, e um e-mail pode ser colado na página da candidatura |

## Limitações reais

Estas limitações vêm das próprias fontes, não do código. O Farol as trata abertamente:

1. **LinkedIn, Indeed e Glassdoor não oferecem API pública de busca de vagas.** Coletar dessas plataformas exigiria raspagem, proibida pelos termos de uso. O Farol não faz isso. Vagas delas entram por um link colado pela pessoa ou pelos alertas que ela já recebe por e-mail, com autorização.
2. **A API da Gupy é destinada às empresas clientes.** Ela não oferece busca aberta para candidatos.
3. **Enviar uma candidatura por API exige credenciais da empresa contratante** nos ATS que publicam vagas abertamente (Greenhouse, Lever e similares). Por isso a Fase 4 é de **modo assistido**: o Farol prepara currículo, carta e respostas e preenche o formulário oficial por uma extensão no navegador da pessoa, que confere e envia ([ADR 0014](adr/0014-extensao-no-navegador-da-pessoa.md)). Não há contorno de CAPTCHA nem envio em massa.
4. **Eventos:** as fontes abertas são fortes na Europa e fracas no Brasil. A busca pública do Eventbrite foi descontinuada, a API do Meetup exige assinatura Pro, a da Sympla atende só organizadores, e Even3 e Doity proíbem a coleta automatizada. Um evento desses sites entra quando a pessoa cola o link. O Sebrae publica eventos em 15 dos 27 estados. Detalhes em [06](06-fontes-e-integracoes.md#eventos-fase-5).
5. **IA:** assinaturas como ChatGPT Plus, Claude Pro ou Gemini não incluem créditos de API. Os níveis gratuitos de API têm limites baixos: no Groq, 8 mil tokens por minuto e cerca de 100 pedidos por dia por modelo; na Cloudflare, cerca de 30 análises por dia no modelo mais capaz. Um modelo local só atende um Farol que consiga chegar a ele, o que deixa de fora o publicado na internet. No caso do Gemini, os termos do nível gratuito permitem usar o conteúdo enviado para melhorar produtos, inclusive com revisão humana. Por isso o Farol não usa a API do Gemini diretamente: os modelos Gemini ficam acessíveis pelo OpenRouter e pela Vercel, só com provedores que não treinam com os dados (ver [06](06-fontes-e-integracoes.md) e [07 — Custos](07-custos.md)).
6. **Hospedagem serverless** (ex.: Vercel) não tem disco persistente, e cada requisição tem no máximo 4,5 MB. Por isso, lá os arquivos ficam no próprio banco, com até 4 MB por arquivo e 100 MB por conta (ver [10 — Implantação gratuita](10-implantacao-gratuita.md)). Volumes maiores vão precisar de armazenamento compatível com S3. Além disso, o plano gratuito da Vercel é só para uso pessoal e não comercial.
7. **Mercado de trabalho:** nenhuma fonte cobre todos os países com a mesma medida. Cada um separa as profissões do seu jeito e publica em datas diferentes, e nenhuma estatística aberta conta as vagas de tecnologia do Brasil ou dos Estados Unidos por profissão. O salário comparável entre países vem de uma pesquisa voluntária. O Farol mostra a fonte, a data e a confiança de cada número e diz o que falta. Detalhes em [06](06-fontes-e-integracoes.md#inteligência-de-mercado-fase-6).
8. **Adolescentes:** o tratamento de dados de menores exige atenção ao melhor interesse (LGPD, art. 14) e às regras do ECA Digital (Lei 15.211/2025). O Farol registra a autorização do responsável por perfil e restringe as categorias de oportunidade conforme a idade (ver [05](05-elegibilidade.md)).

## Premissas adotadas

- A primeira conta criada vira administradora da instalação. Depois dela, o cadastro fica fechado, a não ser que haja um código de convite. Num endereço público, a primeira conta também exige o código de convite.
- A idade nunca é digitada: é calculada a partir da data de nascimento sempre que necessária.
- O currículo principal é a fonte da verdade. Variações e versões personalizadas são cópias, e a IA nunca altera o principal.
- Cidadania europeia dá direito de trabalhar na UE, no EEE e na Suíça. Ela não comprova domínio do idioma local, que é avaliado separadamente em cada vaga.
- Tudo o que depende de credencial externa terá uma tela de configuração clara. Sem credencial válida, a integração aparece como indisponível.
