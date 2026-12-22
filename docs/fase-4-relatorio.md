# Relatório da Fase 4 — Candidaturas

Dezembro de 2026.

## O que foi desenvolvido

O princípio desta fase: **o Farol faz tudo até o formulário preenchido, e a pessoa confere e envia.** Onde não há login, teste, CAPTCHA nem aceite, ele também pode enviar o que já foi aprovado.

**Em cada vaga: preparar e enviar**
- A página da vaga reúne as ações: ver a vaga, analisar com IA, gerar currículo e carta para ela, **Candidatar-se**, salvar para depois e ignorar.
- Cada candidatura tem a própria página, com os documentos escolhidos, as perguntas do formulário, o envio, a etapa, os lembretes, as observações e o histórico.
- O Farol reconhece por onde a candidatura é feita e explica, em cada site, o que ele faz e o que fica com a pessoa ([tabela por site](06-fontes-e-integracoes.md#candidaturas-fase-4)):
  - **formulário sem login** (Greenhouse, Lever, Ashby e sites de empresas): preenche tudo;
  - **site com login** (Gupy e Workday): preenche os dados e as perguntas objetivas; login, testes, aceites e Enviar são da pessoa;
  - **sites que proíbem automação** (LinkedIn, Indeed, Glassdoor, Facebook, Instagram e X): deixa os textos prontos para copiar e não toca na página;
  - **vaga que pede currículo por e-mail:** escreve o e-mail e envia pelo Gmail da pessoa.

**Extensão para Chrome e Edge** ([ADR 0014](adr/0014-extensao-no-navegador-da-pessoa.md))
- Fica num painel ao lado da página da vaga. Reconhece a vaga, preenche os campos, anexa o currículo e a carta em PDF e **para antes do Enviar.**
- Mostra três listas: o que foi preenchido, o que conferir e o que falta a pessoa responder. Dá para responder ali mesmo.
- Entende formulários em português, inglês, espanhol, italiano, francês e alemão, listas de busca, telefone com código do país, formulários em etapas e formulários embutidos no site da empresa.
- **Fila:** abre e preenche, uma por vez, as candidaturas aprovadas.
- **Enviar sozinha** é uma opção, desligada por padrão. Só vale para candidaturas aprovadas, dentro dos limites, e quando a página não tem login, CAPTCHA, teste, aceite, resposta a conferir nem outra etapa.
- Depois do envio, registra no Farol as respostas que ficaram no formulário, o arquivo anexado e uma imagem da página de confirmação.
- Usa o login que a pessoa já tem em cada site. O Farol nunca vê nem guarda senhas.

**Perguntas dos formulários e banco de respostas**
- Perguntas objetivas são respondidas com o perfil: contato, links, idiomas, formação, tempo de experiência, disponibilidade, autorização de trabalho. O que depende de interpretação aparece para conferir. Cidadania europeia nunca vira domínio do idioma.
- **Pergunta nova:** a pessoa responde uma vez, e a resposta serve para as próximas candidaturas.
- **A IA rascunha** as perguntas abertas só com fatos do perfil. O rascunho sempre pede conferência antes de entrar num formulário.
- **Raça, cor, gênero, deficiência, saúde, religião e afins ficam em branco.** O Farol não preenche, não envia à IA e não guarda a resposta.

**Envio pelo Gmail** ([ADR 0015](adr/0015-candidatura-por-email-pelo-gmail-da-pessoa.md))
- Um script que a pessoa instala na própria conta do Google envia os e-mails. A única permissão dele é enviar: não lê a caixa de entrada.
- A pessoa vê e edita o destinatário, o assunto e o texto antes de aprovar. O currículo vai em PDF, e a resposta da empresa chega no e-mail dela.
- Sem o script, o Farol abre o e-mail pronto no Gmail, e a pessoa anexa o currículo e envia.

**Aprovação e modo automático** ([ADR 0016](adr/0016-aprovacao-limites-e-envio-incerto.md))
- Aprovar uma a uma ou em lista. A aprovação congela o currículo e a carta: o que sai é exatamente o que foi aprovado.
- **Modo automático:** escolhe vagas analisadas pelos critérios da pessoa, prepara currículo e carta com a IA e para em "Aguardando aprovação". Os critérios são compatibilidade mínima, empresas permitidas e bloqueadas, países e cidades, modalidade, contrato, nível, idioma, salário e máximo por dia e por operação.
- A única saída sem aprovação, também desligada por padrão, é o e-mail para vagas que pedem currículo por e-mail. Ela não existe para menores de idade.
- **Desligar vale também para a fila:** o e-mail que ia sair sem aprovação volta a esperar por ela se a pessoa desligar a regra, revogar a autorização, bloquear a empresa ou mudar os critérios.

**Limites e proteção contra erro**
- Por perfil: por dia (10), por semana (40), por fonte (5), por operação (5), intervalo mínimo (2 minutos), dias e horários (8h às 20h). Todos ajustáveis.
- Botão para pausar tudo, e pausa automática depois de três erros seguidos, com aviso.
- **Envio incerto:** se a conexão cair no meio, o Farol pergunta se a candidatura saiu e nunca repete sozinho. Até a resposta, a mesma candidatura não é aprovada nem enviada de novo.
- Os limites valem para o que o Farol envia. O que a pessoa envia por conta própria é registrado e conta, mas nunca é bloqueado.

**Acompanhamento**
- **Quadro** com cinco colunas (Preparar, Aprovar, Enviadas, Entrevista, Resultado), com arrastar no computador e menu em qualquer tela. Também há **lista** com filtros e **números** com gráficos.
- As etapas pedidas: encontrada, analisada, selecionada, currículo preparado, aguardando aprovação, enviada, confirmada, em análise, entrevista, aprovada, reprovada, encerrada e expirada. As duas primeiras vêm das vagas e aparecem no funil.
- Cada candidatura guarda empresa, cargo, fonte, link original, data de envio, currículo e versão, carta, respostas, e-mail, observações e histórico de alterações.
- **Lembretes** de entrevista e de tarefas, e um acompanhamento criado sozinho 10 dias depois do envio.
- **Números** por perfil e por operação: funil, envios e entrevistas por semana, resultado por fonte e por nota. Todos são contados dos registros.
- O painel inicial e as notificações mostram o que espera a pessoa.

**Autorização e privacidade**
- Três autorizações novas por perfil, uma para cada recurso: extensão, envio pelo Gmail e modo automático. Revogar tem efeito na hora.
- Perfil de menor só usa os três depois da autorização do responsável, e cada candidatura precisa ser aprovada.
- Política de privacidade na versão `2026-12-22.2`. Cada pessoa vê só o que mudou desde a versão que aceitou.
- A exportação de dados inclui as candidaturas, e a exclusão da conta apaga tudo, com os arquivos.

**Documentação**
- Análise, arquitetura, banco, segurança e LGPD, integrações, custos, roteiro, operação e implantação atualizados, com três decisões novas (ADRs 0014, 0015 e 0016).

## O que está funcionando

Verificado nesta fase:

- `npm run typecheck` e `npm run lint` sem erros nem avisos, e `npm run build` aprovado.
- **504 testes unitários** (35 arquivos) e **199 testes de integração** (17 arquivos), aprovados. Os novos cobrem:
  - o reconhecimento das perguntas e das opções, em vários idiomas;
  - perguntas sensíveis sempre em branco;
  - a conferência do que a IA responde;
  - aprovação, documentos congelados, limites com envios simultâneos e pausas;
  - um só envio sem desfecho por candidatura, e regra desligada com e-mail na fila;
  - o script do Gmail de verdade, executado com um Google simulado: assinatura, prazo, repetição e cota;
  - o modo automático e os critérios;
  - a extensão: código de conexão, consentimento, menor de idade e isolamento entre perfis;
  - exportação, exclusão e rotação de chaves.
- **Leitor de formulários:** 44 verificações sobre formulários de exemplo, num Chromium de verdade (`npm run test:extension`).
- **Extensão completa com o Farol,** num banco descartável: 68 verificações. Elas passam por conectar, preencher, responder no painel, enviar, registrar e percorrer a fila, em imitações do Greenhouse, Lever, Ashby, sites próprios, formulários em etapas e com CAPTCHA. Também cobrem o que dá errado no meio: aba fechada na contagem, página que muda na hora do clique, site que não confirma, confirmação atrasada e formulário devolvido para corrigir.
- **Páginas reais do Greenhouse, do Lever e do Ashby:** a extensão preencheu os formulários com dados fictícios e **com todo envio bloqueado.** Nenhuma candidatura chegou a uma empresa.
- **Telas,** no build de produção: 68 verificações de aprovação, envio sem confirmação, e-mail, etapas, lembretes, limites, modo automático, Gmail, extensão e aceite da política, no computador e no celular, sem erros no navegador.

Correções feitas durante a verificação:

- Uma candidatura com envio sem confirmação podia ser aprovada outra vez, com risco de sair em dobro.
- Desligar o modo automático ou bloquear uma empresa não tirava da fila o e-mail que já ia sair sem aprovação.
- Fechar a aba durante a contagem prendia o envio por dez minutos. Agora ele volta para a fila na hora.
- A confirmação do site se perdia quando chegava depois de a pessoa responder "Ainda não", ou quando a página tinha outro formulário, como o de assinar novidades.
- Aprovar um e-mail usava o último texto salvo, e não o que estava na tela.
- Dois avisos simultâneos da extensão gravavam a mesma resposta duas vezes no banco de respostas.
- O limite diário era lido antes da trava, e dois envios ao mesmo tempo podiam passar juntos.
- O fuso horário, como qualquer lista de seleção, voltava ao valor antigo depois de salvar.
- Um número inválido virava "NaN" no campo.
- Trocar de aba em Limites perdia, sem aviso, o que não tinha sido salvo.
- O quadro, o funil e o painel mostravam contagens diferentes.
- Um e-mail aprovado durante uma pausa dizia "Sai em instantes".
- O aviso de autorização do responsável não levava ao lugar de registrá-la.
- A palavra "buscamos" era confundida com um aviso de golpe ao procurar o endereço de candidatura.
- O aceite da política listava mudanças que a pessoa já tinha aceitado.
- Na página pública da política e na de endereço inexistente, o navegador bloqueava todos os scripts, porque elas eram geradas uma vez só, sem o código de segurança de cada visita. O problema vinha da Fase 1.

## Como testar

1. Entre no Farol e aceite a nova versão da política. A tela lista o que mudou.
2. Abra **Configurações → Integrações → Extensão do navegador** no Chrome ou no Edge do computador. Baixe o pacote, extraia, carregue a pasta como a tela explica e clique em **Conectar este navegador**.
3. Em **Oportunidades**, abra uma vaga e clique em **Candidatar-se**. Escolha o currículo e, se quiser, gere a carta.
4. Clique em **Abrir e preencher**. Na página da vaga, clique no ícone do Farol para abrir o painel e depois em **Preencher**. Confira os campos. **Se for só um teste, feche a página sem enviar.**
5. Responda no painel a uma pergunta que ficou em "Falta você" e veja a resposta em **Banco de respostas**.
6. Para o e-mail, abra **Configurações → Integrações → Envio pelo Gmail**, siga os passos e use o botão de teste, que manda uma mensagem para você mesmo.
7. Em **Configurações → Limites de automação**, confira os limites e veja os critérios do modo automático.
8. Em **Candidaturas**, arraste um cartão entre as colunas, abra **Lista** e **Números** e marque uma entrevista.
9. Rode os testes:

   ```bash
   npm test
   ```

   ```bash
   npm run test:integration
   ```

   ```bash
   npm run test:extension
   ```

   Nenhum deles se candidata a uma vaga, envia um e-mail ou chama uma IA de verdade.

## Quais integrações estão conectadas

**Novas nesta fase:**
- **Extensão para Chrome e Edge,** com preenchimento em Greenhouse, Lever, Ashby, Gupy, Workday e sites de empresas.
- **Gmail da própria pessoa,** só para enviar, por um script do Google Apps Script.
- **API pública do Greenhouse,** para ler as perguntas antes de abrir o formulário.

**Continuam:** as oito fontes de vagas, os alertas por e-mail, o registro por link, os quatro provedores de IA e o agendador, que agora também cuida das candidaturas.

**Ainda não conectados:** eventos, calendário, leitura de respostas por e-mail e notificações externas.

## Quais limitações permanecem

**O que o Farol não faz, por regra**
- **CAPTCHA, login, testes e aceites são da pessoa.** Os formulários do Greenhouse, do Lever e do Ashby têm CAPTCHA: neles, o clique final é sempre dela. O envio pela própria extensão serve para sites de empresas sem essas barreiras.
- **Não há envio por API.** Os sistemas de vagas só oferecem isso às empresas contratantes.
- No LinkedIn, Indeed e Glassdoor, o Farol só prepara os textos. Os termos deles proíbem automação, e insistir arrisca a conta da pessoa.

**O que ainda não foi testado de verdade**
- **Gupy e Workday:** o formulário só aparece depois do login, então a extensão foi testada só em páginas parecidas. A primeira candidatura real pode exigir ajustes.
- **Gmail e IA:** os testes usaram respostas simuladas. O primeiro e-mail e a primeira resposta de IA de verdade acontecem quando a pessoa conectar as contas dela.
- **Edge:** a extensão foi testada no Chromium, a base dos dois navegadores, e não no Edge em si.

**Extensão**
- Não está na loja: a instalação usa o modo do desenvolvedor, e as atualizações são manuais.
- Funciona só no computador. No celular, a pessoa usa os textos prontos.
- **Alguns sites recebem dados antes do Enviar.** O Lever lê o currículo assim que ele é anexado, o Greenhouse guarda o arquivo e o Ashby salva cada resposta. A autorização da extensão avisa disso.
- Um site que mudar o formulário pode deixar campos sem preencher. Eles aparecem como faltando, nunca como prontos.

**E-mail e automação**
- O Google limita contas pessoais a 100 e-mails por dia por scripts.
- E-mails que não cabem nos limites na hora, lembretes e o modo automático dependem do agendador: podem atrasar até cerca de 30 minutos.
- O Farol não lê respostas das empresas. A etapa é atualizada pela pessoa.
- A escolha do modo automático depende da nota da IA, que pode errar. Por isso as candidaturas esperam aprovação.

**Projeto**
- A suíte completa de ponta a ponta continua fora do repositório. Só o teste do leitor de formulários foi versionado.
- **Implantação pendente do lado do dono:** a versão nova ainda não foi publicada na Vercel.

## Quais são os próximos passos

1. Publicar a versão nova na Vercel. A migração roda no deploy de produção.
2. Aceitar a nova política, baixar a extensão **a partir do Farol publicado** e conectar o navegador.
3. Fazer a primeira candidatura real numa vaga do Greenhouse ou do site da empresa e, depois, uma na Gupy, anotando o que não foi preenchido.
4. Se for usar o e-mail, conectar o Gmail e mandar o teste para si mesmo.
5. Deixar o modo automático para quando houver chave de IA e algumas análises conferidas.
6. Iniciar a Fase 5, de eventos: fontes oficiais, calendário, lembretes e exportação `.ics`.
7. Depois:
   - ajustar o preenchimento da Gupy e do Workday com o que aparecer no uso real;
   - avaliar a publicação da extensão na loja;
   - versionar a suíte de ponta a ponta.
