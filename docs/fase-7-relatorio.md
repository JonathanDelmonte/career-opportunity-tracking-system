# Relatório da Fase 7 — Expansão

Dezembro de 2026. É a última fase do [roteiro](08-roteiro.md).

## O que foi desenvolvido

O princípio desta fase: **o Farol conversa com mais serviços, sempre por um canal que a pessoa liga e desliga, e nada muda sozinho.**

**Fontes de vagas** ([ADR 0023](adr/0023-cada-leitura-declara-o-que-cobriu.md) e [ADR 0031](adr/0031-escolaridade-da-vaga-e-paginas-do-iel.md))
- **Nove fontes novas, sem chave:** Remote OK, Jobicy, comunidades brasileiras de tecnologia no GitHub, IEL Carreiras, serviço público de empregos da Suécia e os quadros de empresas no SmartRecruiters, Workable, Recruitee e Personio. São 17 no total.
- **O IEL Carreiras traz o que faltava no Brasil:** estágios de nível médio, técnico e superior, bolsas, vagas de aprendiz e empregos.
- **Uma leitura incompleta aparece como incompleta.** Cada fonte diz que parte da lista trouxe, e só nela uma vaga que sumiu é dada como encerrada.
- **Os outros sites do pedido foram avaliados um a um,** com o motivo de cada um ficar de fora ([lista](06-fontes-e-integracoes.md#vagas-sem-acesso-viável)).

**Buscar e filtrar vagas** ([ADR 0029](adr/0029-a-vaga-guarda-a-area-e-as-palavras.md) e [ADR 0030](adr/0030-a-pesquisa-avulsa-pergunta-na-hora-e-conta-o-que-perguntou.md))
- **Pesquisa avulsa:** a pessoa escreve "estágio em marketing em Belo Horizonte" ou usa os filtros, sem criar uma operação. A tela diz com quantos termos cada fonte foi consultada.
- **Operações sem palavras-chave:** basta uma área, um contrato ou um nível. Também ganharam um objetivo e os países que ficam de fora.
- **Lista de vagas** com filtros por tipo, área, lugar, elegibilidade, operação e fonte, cada opção com a quantidade. Empregos, Estágios, Programas de formação e Internacionais têm página própria no menu.
- **Gráficos** das vagas encontradas por tipo, lugar e área, em Candidaturas › Números.

**Escolaridade** ([regras](05-elegibilidade.md#escolaridade-que-a-vaga-pede))
- O nível que a vaga pede é comparado com a formação do perfil. Num estágio, vale o curso de agora, como na Lei do Estágio. Nas outras vagas, vale o maior nível alcançado.

**Avisos fora do Farol** ([ADR 0024](adr/0024-avisos-por-canais-da-propria-pessoa.md))
- No celular e no computador, no e-mail e no Telegram, por assunto, por perfil e por operação.
- Horário de silêncio, resumo diário por e-mail e um modo discreto, que não diz o assunto.

**Google Agenda e Outlook** ([ADR 0025](adr/0025-gravar-num-calendario-proprio-com-o-login-da-pessoa.md))
- Os eventos salvos vão direto para um calendário separado, criado pelo Farol na conta da pessoa. Ele nunca escreve no calendário principal.

**Respostas das empresas** ([ADR 0026](adr/0026-o-farol-nao-recebe-acesso-a-caixa-do-gmail.md))
- O Farol reconhece no Gmail ou no Outlook as mensagens que respondem às candidaturas. Sugere a etapa e a data da entrevista, mostra o motivo e espera a pessoa confirmar. Também dá para colar um e-mail, sem ligar nada.

**Inteligência artificial** ([ADR 0027](adr/0027-provedores-novos-e-modelo-local.md))
- **Três opções novas:** Cloudflare Workers AI, com cota gratuita; Vercel AI Gateway; e um modelo no computador da pessoa, como no Ollama.
- A pessoa define a ordem e pausa quem quiser. Quando a cota de um acaba, o próximo assume.

**Desempenho** ([ADR 0028](adr/0028-ler-so-o-que-mudou-e-so-o-que-aparece.md))
- **As buscas automáticas liam a lista inteira a cada rodada.** Três operações gastariam cerca de 9 GB por mês, acima dos 5 GB do banco gratuito. Agora gastam cerca de 0,3 GB.
- O painel faz 14 pedidos em vez de 77, e a lista de vagas volta em 0,3 segundo depois de uma mudança no perfil. Antes, levava 12. As medidas estão em [02 — Arquitetura](02-arquitetura.md#desempenho).

**Autorização e privacidade**
- Cada canal começa desligado e tem a própria autorização. Desligar apaga o que o Farol guardava dele.
- Política de privacidade na versão `2026-12-26.2`. Cada pessoa vê só o que mudou desde a versão que aceitou.
- A exportação de dados, a exclusão da conta e a troca da chave mestra incluem tudo o que é novo.

**Documentação**
- Os dez guias atualizados, com nove decisões novas (ADRs 0023 a 0031).

## O que está funcionando

Verificado nesta fase:

- `npm run typecheck` e `npm run lint` sem erros nem avisos, e `npm run build` aprovado.
- **1.225 testes unitários** (65 arquivos) e **504 testes de integração** (33 arquivos), aprovados. Os novos cobrem:
  - cada fonte, com respostas gravadas ou vagas fictícias no formato dela, e o que acontece quando só uma parte responde;
  - a escolaridade pedida, para quem está no ensino médio, no técnico e na faculdade, para quem já se formou e para quem não informou;
  - o filtro de vagas do banco e o da memória, comparados em 200 buscas sorteadas;
  - a criptografia dos avisos, conferida com o exemplo publicado na norma;
  - o login no Google e na Microsoft, a gravação sem repetir compromissos e o que a pessoa apaga por lá;
  - o reconhecimento de respostas em seis idiomas, com os casos em que o Farol não deve reconhecer;
  - as cotas de IA, a troca de provedor e o servidor próprio;
  - isolamento entre contas e perfis, exportação e exclusão.
- **Telas,** no build de produção, em tamanho de computador (1440 px) e de celular (390 px): 105 telas percorridas em cada tamanho, sem erro, link quebrado nem estouro lateral; 176 verificações de uso das Fases 5, 6 e 7 em cada tamanho; e 79 da Fase 4. Todas aprovadas.
- **Extensão:** as 44 verificações do leitor de formulários continuam aprovadas.
- **Migrações:** as sete desta fase foram aplicadas sobre um banco da Fase 6 com 41 mil linhas, sem perder nenhuma.

**Leitura real do IEL Carreiras,** em 26/12/2026: 1.879 vagas em 18 estados, 93% delas de estágio. A escolaridade muda muito o que serve para cada pessoa:

| Perfil fictício | Sem impedimento | Com condições | Impedimento |
| --- | --- | --- | --- |
| Cursa o ensino médio | 352 | 18 | 1.509 |
| Cursa o técnico integrado ao médio | 544 | 36 | 1.299 |
| Cursa a faculdade | 1.382 | 58 | 439 |
| Já se formou e não estuda | 73 | 12 | 1.794 |

A tabela considera só a escolaridade. A idade, a cidade e o curso ainda contam em cada caso.

Correções feitas durante a verificação, antes da publicação:

- As buscas automáticas já deviam ler só o que mudou, mas uma comparação errada desligava isso. Era a causa dos 9 GB por mês.
- Uma publicação falhou na Vercel, provavelmente porque o banco gratuito estava dormindo. Agora a migração espera o banco acordar e tenta até quatro vezes.
- "No Rio de Janeiro", numa busca de eventos, era lido também como o mês de janeiro.
- Uma busca parcial aparecia com a cor de sucesso.
- Siglas de estados do Brasil, como MT, podiam ser lidas como estados dos Estados Unidos.
- Um emprego efetivo no Brasil aparecia como "exterior" e ficava fora do filtro CLT.
- A lista de cursos aceitos num estágio saía cortada.

## Como testar

1. Entre no Farol e aceite a nova versão da política. A tela lista o que mudou.
2. Em **Oportunidades › Pesquisar vagas**, escreva o que procura, como "estágio em marketing em Belo Horizonte". Tire ou acrescente filtros e clique em **Consultar mais**.
3. Em **Operações**, crie uma busca de vagas só com uma área ou só com estágio, sem palavras-chave. Em **Fontes de vagas**, deixe o IEL Carreiras marcado e clique em **Buscar agora**.
4. Abra **Oportunidades › Estágios**. Use os filtros de lugar e de elegibilidade. Numa vaga do IEL, veja a escolaridade pedida e o motivo do resultado.
5. Em **Configurações › Avisos fora do Farol**, clique em **Ligar neste aparelho** e mande um aviso de teste. No iPhone, adicione antes o Farol à Tela de Início.
6. Em **Configurações › Integrações**, conecte o Google Agenda seguindo os passos da tela. Depois, salve um evento e veja o calendário novo na sua conta.
7. Na página de uma candidatura, cole um e-mail da empresa e confira a sugestão. Para isso acontecer sozinho, ligue o Gmail em **Configurações › Integrações › Respostas das empresas**.
8. Em **Configurações › Provedores de IA**, cadastre a Cloudflare e mude a ordem.
9. Rode os testes:

   ```bash
   npm test
   ```

   ```bash
   npm run test:integration
   ```

   Nenhum deles acessa a internet.

## Quais integrações estão conectadas

**Novas, sem cadastro:** as nove fontes de vagas e os avisos no navegador do celular e do computador.

**Novas, com um cadastro gratuito da pessoa.** A tela traz o passo a passo:
- **Avisos no Telegram:** um bot dela.
- **Avisos por e-mail:** o Gmail que já envia as candidaturas.
- **Google Agenda:** um aplicativo no Google Cloud.
- **Respostas no Gmail:** um script na conta dela.
- **IA:** a chave da Cloudflare ou da Vercel, ou um modelo no próprio computador.

**Nova, mas com uma conta do Azure:** o Outlook, para a agenda e para as respostas. A maioria das pessoas não tem essa conta. Sem ela, a agenda funciona pela assinatura do calendário, e as respostas podem ser coladas.

**Continuam:** as outras fontes de vagas, as de eventos e as de mercado, os alertas por e-mail, o registro por link, a extensão, o envio pelo Gmail, a assinatura do calendário, os outros quatro provedores de IA e o agendador.

**Ficaram de fora:**
- **WhatsApp:** a Meta exige conta comercial, um número que não esteja no WhatsApp e modelos de mensagem aprovados, e cobra pelo envio.
- **LinkedIn, Indeed, Glassdoor, Gupy, Vagas.com, InfoJobs, CIEE, Nube, ProgramaThor, Trabalha Brasil, Wellfound, Welcome to the Jungle (antiga Otta), EURES e Eurojobs:** não oferecem uma API aberta ou proíbem a leitura automática. Para boa parte deles, os caminhos continuam sendo os alertas por e-mail, o registro por link e os atalhos de busca.

## Quais limitações permanecem

**O que ainda não foi testado com contas reais**
- Google, Microsoft, Telegram, avisos num celular de verdade, os provedores novos de IA e um modelo local. Os testes usam serviços simulados que seguem a documentação de cada um. A primeira conexão de cada serviço ainda precisa ser conferida.
- O preenchimento do formulário do IEL Carreiras, que só aparece depois do login.
- O Farol publicado não foi usado por dentro nesta fase, porque depende da conta do dono. Só o endereço de saúde e a página da política foram conferidos.

**Vagas**
- **O IEL cobre só parte dos estados,** e o Farol lê as páginas do portal, não uma API. Se o formato mudar, a leitura falha, a tela avisa, e as vagas guardadas continuam.
- **O curso não é comparado, só o nível.** Um estágio de Engenharia aparece sem impedimento para quem estuda Direito. A descrição da vaga traz os cursos aceitos.
- A escolaridade só é conferida quando a fonte a informa num campo próprio ou no título de um estágio.
- A área é deduzida do título. Em 2.090 títulos reais, 97% ganharam uma, e algumas podem estar erradas.
- O formato dos atalhos para LinkedIn, Indeed, Gupy, EURES e Google vem de descrições de terceiros. Se um site mudar, o atalho abre sem os filtros.

**Avisos, agendas e e-mail**
- No iPhone, os avisos só funcionam com o Farol instalado na Tela de Início (iOS 16.4 ou mais novo).
- O que falha e o que vem das fontes espera a rodada do agendador, a cada 30 minutos.
- Uma empresa que escreve de um endereço sem relação com o nome dela pode não ser reconhecida.

**Inteligência artificial**
- O Farol publicado não alcança um modelo no computador de casa. Isso só funciona para quem roda o Farol no próprio computador ou publica o modelo com HTTPS e chave.

**Projeto**
- **A hospedagem gratuita é para uso pessoal,** pelos termos da Vercel. O banco tem 1 GB. As fontes developers.events, Sebrae e Adzuna também não permitem uso comercial sem autorização.
- **O banco de produção não tem backup automático.** O guia mostra como fazer um à mão ([09](09-operacao.md#backups)).
- A suíte completa de ponta a ponta continua fora do repositório.

## Quais são os próximos passos

O roteiro termina aqui. O que mais ajuda a partir de agora é usar o Farol com dados de verdade:

1. Entrar no Farol publicado, aceitar a política e ligar os avisos no celular.
2. Conferir a formação de cada perfil: a escolaridade das vagas depende dela.
3. Criar uma operação para cada objetivo, com o IEL Carreiras marcado para quem estuda.
4. Conectar o Google Agenda e ligar as respostas no Gmail. São as duas primeiras conexões com contas reais.
5. Cadastrar as chaves gratuitas do Groq e da Cloudflare, para uma cobrir a cota da outra.
6. Fazer um backup do banco e guardar a `MASTER_KEY` fora do servidor.

Ideias para depois, sem data: comparar o curso com os que o estágio aceita, ajustar os pesos da nota de compatibilidade, avisar quando um país ou uma profissão mudar muito, publicar a extensão na loja do Chrome, enviar e-mails por outros serviços além do Gmail e automatizar o backup.

Para virar um produto, ainda faltam cobrança, termos de uso, e-mail transacional, hospedagem comercial e as autorizações das fontes citadas acima.
