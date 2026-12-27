# 08 — Roteiro

Cada fase só começa depois que a anterior cumpre seus critérios de aceite. Itens que dependem de credenciais externas são entregues com uma tela de configuração. Sem credencial, aparecem como indisponíveis.

## Fase 1 — Fundação ✅

Contas, 2FA, sessões, auditoria, consentimento, perfis completos, regras de elegibilidade, currículos editáveis com versões e exportação PDF/DOCX, importação de currículo, documentos criptografados, visão geral, notificações, exportação e exclusão de dados. Ver o [relatório da Fase 1](fase-1-relatorio.md).

## Itens de base

- ✅ Implantação gratuita na Vercel com banco Neon e arquivos no próprio banco (ver [10 — Implantação gratuita](10-implantacao-gratuita.md)).
- ✅ Agendador gratuito a cada 30 minutos, com alternativas fora da Vercel (ver [ADR 0009](adr/0009-agendador-gratuito-a-cada-30-minutos.md)).
- Backups automáticos do banco de produção.
- Driver de armazenamento compatível com S3 (Cloudflare R2), para quando os arquivos não couberem mais no banco.
- ✅ Testes de tela no repositório, com um comando (ver [Testes de tela](09-operacao.md#testes-de-tela) e a [ADR 0034](adr/0034-testes-de-tela-com-um-comando.md)).
- Importação do perfil a partir de um arquivo `farol-export/1`, para mudar de instalação sem redigitar.

## Fase 2 — Operações e pesquisa ✅

**Entregas:** criar, editar, pausar, reativar, duplicar e excluir operações; busca automática a cada 30 minutos e botão **Buscar agora**; filtros (palavras-chave incluídas e excluídas, países e regiões, cidades, modalidade, tipo de contrato, nível, idioma do anúncio, salário mínimo e idade máxima da vaga); conectores Remotive, Arbeitnow, Himalayas, Adzuna, Jooble e quadros Greenhouse, Lever e Ashby de empresas-alvo; normalização; deduplicação entre fontes; agendador com reservas no banco; histórico de execuções com o resultado de cada fonte; tela de chaves e limites por fonte; elegibilidade aplicada a cada vaga; alertas por e-mail e registro de vagas por link. Ver o [relatório da Fase 2](fase-2-relatorio.md).

**Critérios de aceite:**

- ✅ Cada execução mostra as fontes consultadas e a situação de cada uma. Uma busca parcial é identificada como parcial.
- ✅ Uma vaga presente em duas fontes aparece uma vez, com as duas origens.
- ✅ Uma fonte sem credencial aparece como "Sem chave" e não quebra a execução.
- ✅ Vagas incompatíveis com a idade ou com os direitos de trabalho do perfil são sinalizadas com o motivo e a base legal.
- ✅ Cada conector tem testes com respostas reais gravadas, e os limites de uso e a atribuição exigida são respeitados.

**Ficou para depois:** ~~excluir países, filtrar por área e fazer uma pesquisa pontual sem criar operação~~ (feitos na Fase 7).

## Fase 3 — Inteligência artificial ✅

**Entregas:**

- chaves por provedor (Groq, OpenRouter, Anthropic e OpenAI), conferidas antes de salvar e guardadas criptografadas;
- análise de compatibilidade explicável: nota calculada pelo código com critérios ponderados, evidências do perfil, lacunas, idiomas e elegibilidade;
- currículo personalizado como currículo novo, nunca no principal, com comparação lado a lado;
- carta de apresentação, banco de respostas e termos de busca alternativos;
- verificador de fidelidade em todo texto gerado;
- rota por tipo de tarefa, alternativa automática entre provedores e fila;
- limite de gasto mensal com reserva do pior caso e tela de consumo;
- consentimento por perfil para o envio de dados à IA.

Ver o [relatório da Fase 3](fase-3-relatorio.md).

**Critérios de aceite:**

- ✅ Nenhuma experiência, competência ou certificado que não exista no perfil aparece no resultado. O verificador de fidelidade confere cada frase, e testes automáticos cobrem os casos.
- ✅ O currículo principal nunca é alterado: a versão da vaga é um currículo novo.
- ✅ Cada resultado registra o provedor e o modelo, e cada chamada registra tokens e custo.
- ✅ O limite de gasto é respeitado, com o pior caso reservado antes de cada chamada paga.
- ✅ Sem consentimento do perfil ou sem chave, nada é enviado.

**Ficou para depois:**

- testar com chaves reais (todos os testes usaram respostas simuladas);
- ~~modelos locais (Ollama)~~ (feito na Fase 7);
- Gemini pela API direta, se o Google oferecer um plano gratuito que não use os dados (hoje, só pelo OpenRouter);
- pesos da nota ajustáveis pela pessoa;
- uma conferência de fidelidade que entenda o sentido das frases, além das regras atuais;
- ~~a suíte de ponta a ponta versionada no repositório~~ (feita depois da Fase 7).

## Fase 4 — Candidaturas ✅

**Entregas:**

- modo manual assistido: em cada vaga, analisar, gerar currículo e carta, ver, enviar, ignorar ou salvar para depois;
- extensão para Chrome e Edge, que preenche o formulário oficial, mostra o que conferir e para antes do Enviar;
- envio pelo Gmail da própria pessoa, para vagas que pedem currículo por e-mail;
- textos prontos para copiar onde os termos do site proíbem automação;
- banco de respostas ligado aos formulários: cada pergunta nova é respondida uma vez;
- aprovação uma a uma ou em lista, com os documentos congelados no momento da aprovação;
- modo automático com critérios, que prepara as candidaturas e espera a aprovação;
- limites por dia, semana, fonte e operação, intervalo, dias e horários, pausa manual e pausa automática depois de erros;
- acompanhamento em quadro, lista e números, com 11 etapas, histórico, observações, lembretes e entrevistas;
- registro do que saiu em cada candidatura;
- autorização do responsável para perfis de adolescentes.

Ver o [relatório da Fase 4](fase-4-relatorio.md).

**Critérios de aceite:**

- ✅ Sem contorno de CAPTCHA e sem envio em massa. Onde há CAPTCHA, login, teste ou aceite, o Farol para e a pessoa conclui.
- ✅ Cada candidatura guarda exatamente o que foi enviado: os PDFs, a versão do currículo, a carta, as respostas, o e-mail, a data e a imagem da confirmação.
- ✅ O envio automático só existe onde é permitido. Nenhum sistema de vagas tem API para o candidato, então nada é enviado por API. Sem um clique da pessoa em cada uma, saem só as candidaturas que ela já aprovou, em formulários sem barreiras, e os e-mails, se ela ligar cada opção.

**Ficou para depois:**

- testar a Gupy e o Workday numa candidatura de verdade, com o login da pessoa;
- testar o envio pelo Gmail e as respostas de IA com contas reais;
- publicar a extensão na Chrome Web Store;
- preencher formulários no celular;
- enviar por outros provedores de e-mail, como o Outlook;
- ~~reconhecer respostas das empresas por e-mail~~ (feito na Fase 7, com autorização).

## Fase 5 — Eventos ✅

**Entregas:**

- busca por frase em português ou por filtros: assunto, tipo, cidade, estado, país ou região, período, formato, preço e idioma;
- seis fontes abertas, sem chave: confs.tech, developers.events, Agenda Tech Brasil, lojas estaduais do Sebrae, OpenAgenda e Luma;
- agendas que a pessoa acompanha: cidades do Luma, grupos do Meetup e qualquer calendário `.ics`;
- registro por link (Sympla, Even3, Doity, Eventbrite e outros) e cadastro à mão;
- busca na web opcional, com a chave da pessoa na Tavily, e leitura das páginas pela IA;
- 20 categorias e distinção entre eventos confirmados e com informações incompletas;
- operações de eventos, com histórico e aviso do que é novo;
- calendário por mês, semana e dia, com interesse, inscrição, presença e observações;
- lembretes configuráveis e aviso de cancelamento, adiamento e mudança de data, horário ou local;
- exportação `.ics`, links para o Google Agenda e o Outlook e endereço privado de assinatura.

Ver o [relatório da Fase 5](fase-5-relatorio.md).

**Critérios de aceite:**

- ✅ Cada evento mostra a origem, a data da última conferência e o link oficial. Quando falta algo, a página diz o que falta.
- ✅ Uma busca mostra a situação de cada fonte. Uma que não respondeu aparece como tal, e a busca é identificada como parcial.
- ✅ Cada conector tem testes com respostas gravadas, sem dados pessoais, e respeita os limites, o `robots.txt` e a atribuição.
- ✅ A pessoa não precisa lembrar das datas: os lembretes são criados ao salvar e refeitos quando a data muda.

**Mudança em relação ao plano:** o Ticketmaster ficou de fora. A API dele cobre shows, esportes e teatro, e quase nada de eventos profissionais. No lugar, entraram fontes que cobrem o que o Farol procura, como o Sebrae e o OpenAgenda.

**Ficou para depois:**

- testar com contas reais a busca na web, a leitura por IA e a assinatura no Google Agenda e no Outlook;
- fontes de eventos nos 12 estados em que o Sebrae não publica, entre eles Minas Gerais;
- ~~lembretes por e-mail e no celular~~ (feitos na Fase 7);
- ~~gravação direta no Google Agenda e no Outlook, por OAuth~~ (feita na Fase 7);
- autorização do Sebrae, da Agenda Tech Brasil e do developers.events, se o Farol virar um produto pago.

## Fase 6 — Inteligência de mercado ✅

**Entregas:**

- demanda: tendência dos anúncios de vagas, áreas que crescem ou encolhem, países com mais profissionais e com mais vagas abertas, trabalho remoto e inteligência artificial nos anúncios;
- tecnologias e linguagens mais usadas e mais pedidas, por país;
- o que as vagas lidas pelo Farol pedem: tecnologias, idiomas, diploma, nível, modalidade, patrocínio de visto e as empresas que mais contratam;
- ranking de 53 países para cada perfil, em cinco partes com peso ajustável: salário que sobra, demanda, concorrência, idioma e direito de trabalho;
- página de cada país e comparação lado a lado de até seis mercados, com Brasil, União Europeia, Estados Unidos, Canadá e Reino Unido prontos;
- condições para profissionais estrangeiros, com as páginas oficiais;
- 14 profissões, com salários por país e por experiência, projeção de dez anos, formação e tecnologias;
- relatórios comparativos com os números do dia, em PDF e planilha, com leitura opcional por IA;
- tela de fontes e método, com a última leitura, a licença e o que cada fonte não mostra.

Ver o [relatório da Fase 6](fase-6-relatorio.md).

**Critério de aceite:**

- ✅ Todo número cita a fonte e a data, e o tamanho da amostra quando a fonte o informa. Além disso, cada um tem um nível de confiança, com o motivo.

**Mudança em relação ao plano:** o plano era partir das vagas coletadas. Elas dizem o que as empresas pedem, mas não onde há mais vagas: isso mediria as fontes conectadas, não o mercado. A base virou a estatística pública, e as vagas do Farol entram como uma amostra identificada. As da Adzuna ficam fora por causa dos termos de uso.

**Ficou para depois:**

- testar a leitura por IA com uma chave real;
- salários oficiais no Brasil mais novos que o Censo de 2022, por profissão;
- vagas abertas no Brasil e nos Estados Unidos, por profissão, quando houver uma fonte aberta;
- outras áreas além da tecnologia: o modelo já permite, e faltam as profissões e os códigos de cada país;
- aviso quando um país ou uma profissão mudar muito;
- atualizar uma vez por ano os cinco resumos em arquivo (`npm run market:snapshots`).

## Fase 7 — Expansão ✅

**Entregas:**

- dez fontes novas de vagas, todas sem chave: Remote OK, Jobicy, comunidades de tecnologia no GitHub, serviço público de empregos da Suécia, IEL Carreiras, ONU e quadros no SmartRecruiters, Workable, Recruitee e Personio. As outras que o pedido cita foram avaliadas uma a uma, com o motivo de cada uma ficar de fora;
- pesquisa avulsa de vagas, por frase ou filtros, sem criar uma operação, com atalhos para os sites que o Farol não lê;
- texto completo da vaga colado pela pessoa, quando a fonte só manda um resumo;
- operações por área, contrato ou nível, sem exigir palavras-chave, com objetivo e países que ficam de fora;
- lista de vagas com filtros por tipo, área, lugar, elegibilidade, operação e fonte, páginas próprias no menu e gráficos do que foi encontrado;
- escolaridade que a vaga pede comparada com a formação do perfil;
- avisos no celular, no computador, no e-mail e no Telegram, por assunto, perfil e operação;
- eventos salvos gravados direto no Google Agenda e no Outlook, por OAuth;
- respostas das empresas reconhecidas no Gmail e no Outlook, com a etapa e a entrevista sugeridas;
- três opções novas de IA: Cloudflare Workers AI, Vercel AI Gateway e um modelo no computador da pessoa;
- desempenho medido e corrigido, para as buscas automáticas caberem na cota do banco gratuito.

Ver o [relatório da Fase 7](fase-7-relatorio.md).

**Critérios de aceite:**

- ✅ Cada canal novo começa desligado, tem a própria autorização e pode ser desfeito. Desligar apaga o que o Farol guardava dele.
- ✅ Nada muda sozinho: uma resposta reconhecida no e-mail é sempre uma sugestão, e o Farol nunca escreve no calendário principal da pessoa.
- ✅ Cada conector tem testes sem internet e respeita os limites, o `robots.txt` e a atribuição da fonte.
- ✅ O que uma fonte não respondeu aparece na tela, e a busca é identificada como parcial.
- ✅ As buscas automáticas de três operações leem cerca de 0,3 GB por mês do banco, dentro dos 5 GB do plano gratuito.

**Mudança em relação ao plano:** o Farol não recebe acesso ao Gmail. O plano era ler as respostas por OAuth, mas isso deixaria no servidor do Farol a chave da caixa inteira. Quem lê é um script na conta da própria pessoa, que manda só o que combina com as candidaturas. No Outlook, a leitura é por OAuth, como estava previsto.

**Ficou para depois:**

- testar com contas reais do Google, da Microsoft, do Telegram e de cada provedor de IA, e com um modelo local (todos os testes usaram serviços simulados);
- testar o preenchimento dos formulários do IEL Carreiras e do Inspira, da ONU, com o login da pessoa;
- conectar o Le Forem (Bélgica) e o Reed (Reino Unido), e pedir a confirmação da agência de emprego da Alemanha, para usar a interface dela;
- comparar o curso, e não só o nível, com os que o estágio aceita;
- uma fonte de trabalho voluntário e outra de vagas em universidades: nenhuma das avaliadas permite a leitura ou rende o bastante;
- um programa no computador da pessoa que leve as tarefas de IA do Farol publicado a um modelo local.
