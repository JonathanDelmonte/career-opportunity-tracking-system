# 04 — Segurança e LGPD

## Autenticação

- **Senhas:** hash Argon2id com os parâmetros da biblioteca `@node-rs/argon2` (m = 19.456 KiB, t = 2, p = 1), que são o mínimo recomendado pela OWASP. A senha precisa ter de 10 a 128 caracteres. Não pode ser uma senha comum, repetir um único caractere nem conter o e-mail ou o primeiro nome. Com menos de 14 caracteres, precisa combinar três tipos de caractere. A mesma regra vale para cadastro, troca de senha e linha de comando (`src/modules/auth/policy.ts` e `password.ts`).
- **Erro genérico:** a mensagem "E-mail ou senha incorretos." não revela se a conta existe. Quando o e-mail não existe, a senha é verificada contra um hash fictício, para o tempo de resposta não denunciar a diferença.
- **Limite de tentativas** (`src/modules/auth/rate-limit.ts`), contado na trilha de auditoria, sem Redis:
  - até 5 falhas por e-mail e 25 por IP em 15 minutos;
  - depois de 10 falhas seguidas, a conta é bloqueada por 15 minutos e a pessoa recebe uma notificação.
- **Verificação em duas etapas (TOTP):** compatível com qualquer aplicativo autenticador (SHA-1, 6 dígitos, 30 segundos, tolerância de um intervalo). Cada código só pode ser usado uma vez. O segredo é guardado criptografado. São gerados 8 códigos de recuperação de 16 caracteres (cerca de 79 bits), guardados só como hash SHA-256; cada um vale uma vez e eles não dependem da chave mestra.
- **Cadastro:** a primeira conta vira administradora. Com `INVITE_CODE` definido, toda conta criada pela página de cadastro precisa do código de convite, inclusive a primeira. Sem `INVITE_CODE`, em produção a primeira conta só pode ser criada pela linha de comando, porque num endereço público quem chegasse primeiro viraria administrador. Fora de produção, a primeira conta pode ser criada sem código. O código é comparado em tempo constante (resumos SHA-256). Códigos errados ficam na auditoria e contam para um limite de 10 por IP e 100 no total em 15 minutos. `ALLOW_REGISTRATION=true` abre o cadastro para qualquer pessoa.
- **Redefinição de acesso:** ainda não há envio de e-mail, então quem esquece a senha ou perde o autenticador pede ao administrador da instalação. Ele roda `npm run user:reset` (ver [09 — Operação](09-operacao.md)). A redefinição encerra todas as sessões, fica na auditoria (sem a senha) e gera uma notificação para a pessoa.

## Sessões

- O cookie leva um token aleatório de 256 bits. O banco guarda só o SHA-256 dele: quem ler o banco não consegue se passar pela pessoa.
- Em produção o cookie se chama `__Host-farol_session` e é `HttpOnly`, `Secure` e `SameSite=Lax`.
- A sessão vale 30 dias, renovados com o uso (`SESSION_TTL_DAYS`). Uma sessão que ainda espera o segundo fator expira em 10 minutos.
- Em Configurações → Segurança, a pessoa vê as sessões ativas (dispositivo, IP e último acesso) e pode encerrar qualquer uma ou todas as outras. Trocar a senha encerra as demais sessões.

## Controle de acesso e separação de dados

- Toda página privada, Server Action e rota de API chama `requireUser()`, que valida a sessão no banco.
- Toda operação sobre um perfil chama `assertProfileOwner()`. Um recurso de outra conta responde 404, para não revelar que existe.
- Os testes de integração cobrem o acesso cruzado: uma conta tenta ver, alterar e excluir perfis de outra e baixar documentos dela, e não consegue. O teste de ponta a ponta da Fase 1 verificou também currículos e exportações.
- Na Fase 2, os testes cobrem também operações, execuções, vagas encontradas e alertas por e-mail: uma conta não executa a operação de outra, não abre as vagas dela, e as vagas de canais privados de um perfil não aparecem nem para outro perfil da mesma conta.
- Na Fase 4, o mesmo vale para candidaturas, arquivos enviados e conexões da extensão: o código de um navegador só alcança o perfil em que ele foi conectado, e nem outro perfil da mesma conta responde a ele.
- Na Fase 6, o mesmo vale para os relatórios de mercado e os arquivos deles, a profissão escolhida e os pesos do ranking.
- Na Fase 5, os testes cobrem eventos salvos e privados, observações, lembretes, agendas, páginas da web e o endereço de assinatura: nada disso é lido, alterado nem exportado por outra conta ou por outro perfil.

## Criptografia

- **Chave mestra** (`MASTER_KEY`, 32 bytes): dela saem, por HKDF-SHA256, três chaves independentes: uma para campos, uma para arquivos e uma para HMAC.
- **Campos sensíveis:** contato, telefone, endereço, contato do responsável e segredo do autenticador usam AES-256-GCM com IV aleatório. Cada valor fica ligado ao seu contexto por dados autenticados (AAD), como o campo e o perfil. Um valor copiado para outro registro não decifra. Formato: `v1.<chave>.<iv>.<tag>.<cifra>`.
- **Chaves de API das fontes** (Adzuna, Jooble, Himalayas e Tavily) **e dos provedores de IA**, inclusive a de um servidor próprio: AES-256-GCM, com a conta e a fonte ou o provedor como contexto. A chave nunca volta para o navegador; a tela mostra só os 4 últimos caracteres.
- **Candidaturas:** as respostas dos formulários, o rascunho e o texto dos e-mails, as respostas que saíram e o segredo que assina os pedidos ao Gmail usam AES-256-GCM, com o registro como contexto.
- **Contas conectadas:** o segredo do aplicativo de login e os tokens do Google e da Microsoft usam AES-256-GCM, com o perfil, o serviço e o uso como contexto. O mesmo vale para o endereço dos aparelhos e o token do bot dos [avisos](#avisos-fora-do-farol).
- **Mensagens das empresas:** quem enviou, o assunto, o trecho e o link usam AES-256-GCM, com o perfil e a mensagem como contexto.
- **Endereços de calendários `.ics`:** muitos trazem um código de acesso. O endereço inteiro é criptografado, com a agenda como contexto, e a tela mostra só o site.
- **Arquivos:** documentos, currículos importados e os arquivos das candidaturas (currículo e carta enviados, imagem da confirmação) são criptografados com AES-256-GCM antes de chegar ao disco ou ao banco, com a chave de armazenamento como contexto. Um conteúdo copiado de um arquivo para outro não decifra. O tipo real do arquivo é conferido pelos bytes iniciais: só PDF, DOCX, PNG e JPEG são aceitos. Em servidor próprio, o limite é de 10 MB por arquivo e 500 MB por conta. Na Vercel, é de 4 MB por arquivo, por causa do limite de 4,5 MB por requisição, e de 100 MB por conta, porque os arquivos ocupam o espaço do banco.
- **Rotação da chave mestra:** a chave antiga vai para `MASTER_KEY_PREVIOUS` e a nova para `MASTER_KEY`. Os dados continuam legíveis durante a troca, e `npm run keys:rotate` recriptografa tudo com a chave nova (ver [09 — Operação](09-operacao.md) e [ADR 0004](adr/0004-criptografia-aes-gcm-hkdf.md)).
- **Perda da chave:** sem a `MASTER_KEY`, os dados criptografados ficam irrecuperáveis. Guarde a chave fora do servidor e separada dos backups do banco.

## Proteções da aplicação web

- Política de segurança de conteúdo (CSP) com nonce por requisição. Sem scripts de terceiros.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` sem câmera, microfone, localização nem pagamento, e `Cross-Origin-Opener-Policy: same-origin`.
- `X-Frame-Options: SAMEORIGIN` e `frame-ancestors 'self'`: a página só pode ser incorporada por ela mesma, o que a prévia de PDF do currículo exige.
- HSTS de dois anos em produção.
- As Server Actions do Next.js verificam a origem da requisição. Os redirecionamentos depois do login só aceitam caminhos internos (`src/lib/safe-next.ts`).

## Buscas e páginas externas

- **O que sai do Farol:** as fontes de vagas recebem só os critérios da operação (palavras-chave, países e cidades). O que cada fonte de eventos recebe está em [Eventos e calendário](#eventos-e-calendário). Nenhum dado do perfil é enviado. As requisições se identificam com um `User-Agent` genérico (`Farol/0.2 (busca de vagas)`), sem e-mail nem endereço da instalação.
- **Leitura de links registrados** (`src/lib/safe-fetch.ts`), com proteção contra SSRF:
  - só `http` e `https`, nas portas 80 e 443;
  - o endereço é resolvido na hora da conexão, e qualquer endereço interno é recusado: rede local, loopback, link-local, CGNAT, faixas de documentação, multicast, NAT64, 6to4 e Teredo. Isso também barra a troca de DNS entre a checagem e a conexão (DNS rebinding);
  - cada redirecionamento é checado de novo, até 4;
  - limite de 10 segundos e 2 MB, e só páginas HTML. Para calendários `.ics`, 20 segundos e 5 MB;
  - até 30 registros por hora por conta;
  - sites que proíbem leitura automatizada ou exigem login (LinkedIn, Indeed, Glassdoor, Wellfound, Welcome to the Jungle, Facebook, Instagram, X) não são abertos.
- **Leituras sem a pessoa pedir** (lojas do Sebrae, conferência diária de eventos e páginas achadas na web) seguem o `robots.txt` do site. Se o site recusar a leitura, o Farol para e mostra a fonte como indisponível.
- **Rodada do agendador** (`/api/v1/tarefas/busca`): exige `Authorization: Bearer <CRON_SECRET>`, comparado em tempo constante. Sem `CRON_SECRET` configurado, a rota responde 503 e não faz nada. A resposta traz só contagens, sem dados pessoais.

## Alertas por e-mail

- O script roda na conta Google da própria pessoa. O Farol não recebe senha nem acesso à caixa de e-mail: recebe só os alertas de vagas que o script encontra (ver [ADR 0010](adr/0010-alertas-por-email-com-apps-script.md)).
- O script confere o endereço de quem mandou cada mensagem. A busca do Gmail devolve a conversa inteira, e o que a pessoa respondeu ou encaminhou fica na conta dela.
- Cada envio diz a versão do script. Quando a versão instalada é antiga, a página dos alertas e a lista de Integrações pedem a troca.
- Cada perfil tem um token próprio (`farol_alerta_` seguido de 256 bits aleatórios). Ele aparece uma única vez, dentro do script gerado. O banco guarda só o resumo SHA-256 e os 4 últimos caracteres, para identificação.
- Gerar um token novo invalida o anterior. Desativar os alertas apaga o token: o script passa a receber 401 na hora. As vagas já recebidas continuam no perfil.
- O Farol extrai de cada alerta só as vagas (endereço, título e o resumo que o alerta traz) e descarta o resto do e-mail, sem guardar.
- Limites: 2,5 MB por e-mail, 300 e-mails por dia por perfil e 10 tokens novos por hora por conta.

## Inteligência artificial

- **Só com autorização do perfil:** nenhuma tarefa de IA roda sem o consentimento `ai_processing` do perfil. Num perfil de menor, também é exigida a autorização do responsável registrada. A conferência acontece ao pedir e de novo ao executar: uma autorização revogada no meio do caminho cancela a tarefa.
- **Minimização:** a IA recebe só um resumo profissional do perfil:
  - competências com a situação e o nível;
  - experiências, projetos, formação, certificações e idiomas;
  - preferências de trabalho e instruções permanentes;
  - para sugerir termos de busca, o nome, o objetivo e os critérios da operação;
  - o país de residência e a indicação de menor de idade;
  - o texto da vaga ou da pergunta.

  Nunca recebe nome, e-mail, telefone, endereço, documentos, data de nascimento, idade exata, cidade, nacionalidades, autorizações de trabalho, dados do responsável, links pessoais nem arquivos. A tela de autorização mostra as duas listas, e o texto aceito fica gravado no consentimento.
- **Limpeza dos textos livres** (`src/modules/ai/privacy.ts`): antes do envio, descrições, destaques e instruções passam por uma limpeza que troca nome, e-mail, telefone, CPF, endereço, data de nascimento, idade exata e links pessoais por marcadores. O nome, o objetivo e os critérios de uma operação passam pela mesma limpeza e perdem também a cidade e o estado da pessoa. O nome da pessoa entra só no documento final, posto pelo código.
- **Leitura de currículo** (`src/modules/resumes/import/ai/mask.ts`): na importação, o texto do arquivo vai para a IA só quando a pessoa deixa ligada a leitura com IA. O arquivo em si nunca vai. Antes, o Farol troca por marcadores o nome, os contatos, o endereço, a cidade e o estado da pessoa, o nascimento, os documentos, o estado civil, a nacionalidade e os links pessoais, e retira a seção de referências, que traz dados de outras pessoas. A troca é feita por regras, com base no perfil e no próprio arquivo. Um dado escrito de um jeito fora do comum pode escapar, e por isso a leitura com IA é uma escolha a cada importação ([ADR 0013](adr/0013-leitura-de-curriculo-por-numero-de-linha.md)).
- **Texto da vaga colado pela pessoa** (`hideOwnData`, em `src/modules/ai/privacy.ts`): quem copia uma página com a conta aberta pode levar junto os próprios dados. Antes de salvar, o Farol troca por marcadores o nome, o e-mail da conta e os do perfil, o telefone, o endereço, os links pessoais e o contato do responsável. Os contatos da empresa e a idade mínima ficam, porque fazem parte do anúncio. Um dado que não está no perfil não é reconhecido, e por isso a tela pede só a descrição da vaga ([ADR 0033](adr/0033-a-pessoa-cola-o-texto-da-vaga.md)).
- **Conteúdo de terceiros:** o anúncio da vaga, inclusive o colado, e as perguntas de formulários vão entre marcações próprias, tratados como dado. As regras do pedido mandam ignorar qualquer instrução que venha de dentro deles. A resposta só é aceita no formato do esquema.
- **Perguntas sensíveis** (`src/modules/ai/sensitive.ts`): perguntas sobre raça, cor ou etnia, gênero e orientação sexual, deficiência, saúde e gravidez, religião, opinião política e filiação sindical, estado civil e filhos, antecedentes criminais e dados biométricos ou genéticos nunca vão para a IA nem recebem resposta automática. A tela avisa que a pessoa pode responder sozinha, se quiser.
- **Fidelidade:** a IA não decide a nota, e todo texto gerado passa pelo verificador, frase por frase ([ADR 0012](adr/0012-ia-le-e-o-codigo-decide.md)). O currículo principal nunca é alterado.
- **Chaves dos provedores:** a chave é conferida com o provedor antes de ser salva e fica criptografada com a conta e o provedor como contexto. Ela nunca volta para o navegador, e a tela mostra só os 4 últimos caracteres. Uma chave recusada pelo provedor sai das rotas até ser trocada. A chave de um servidor próprio só vai para o endereço em que foi cadastrada: trocar o endereço exige digitá-la de novo.
- **Servidor próprio** (`checkServerUrl` e `serverFetch`, em `src/lib/safe-fetch.ts`): quem chama o endereço informado é o servidor do Farol, e por isso ele passa pela mesma proteção contra SSRF dos links registrados. Um endereço público precisa de `https://`. Um endereço interno só funciona se quem administra a instalação o liberar em `AI_LOCAL_HOSTS`, com a porta. O Farol não segue redirecionamentos.
- **Transferência internacional:** os provedores (Anthropic, OpenAI, Groq, OpenRouter, Cloudflare e Vercel) ficam fora do Brasil, em geral nos Estados Unidos. Num servidor da própria pessoa, o conteúdo vai só para o endereço que ela informou. A autorização do perfil informa isso em destaque e serve de base para a transferência (LGPD, art. 33, VIII). Pelo OpenRouter, o Farol só aceita provedores que não guardam nem usam o conteúdo para treino; pela Vercel, os que não o usam para treino. O Gemini direto não é usado, porque o nível gratuito do Google pode usar o conteúdo para melhorar os produtos.
- **Gasto sob controle:** o limite mensal reserva o pior caso antes de cada chamada paga, e há no máximo 60 pedidos manuais por hora por conta.
- **Registros:** cada chamada guarda provedor, modelo, tokens, custo e tempo, sem o conteúdo enviado nem a resposta. Os logs do servidor registram só identificadores e tipos de erro.

## Candidaturas

As decisões estão nos ADRs [0014](adr/0014-extensao-no-navegador-da-pessoa.md), [0015](adr/0015-candidatura-por-email-pelo-gmail-da-pessoa.md) e [0016](adr/0016-aprovacao-limites-e-envio-incerto.md).

### O que nunca acontece

- O Farol não contorna CAPTCHA, não cria contas, não responde testes, não aceita termos pela pessoa e não envia em massa.
- Ele não vê nem guarda senhas de sites de vagas: a extensão ignora campos de senha e usa a sessão que a pessoa já tem.
- No LinkedIn, Indeed, Glassdoor, Wellfound, Welcome to the Jungle, Facebook, Instagram e X, a extensão não lê nem altera a página. O Farol só oferece os textos para copiar.

### Extensão do navegador

- **Código de conexão:** `farol_ext_` seguido de 256 bits aleatórios. Aparece uma vez, vai direto para a extensão, e o banco guarda só o resumo SHA-256 e os 4 últimos caracteres. Vale para um perfil, em até 5 navegadores. Desconectar na tela faz o código parar na hora.
- **O que ele alcança:** só as ações da extensão (`/api/v1/extensao/<ação>`). Não abre o Farol, não lista outros perfis, não exclui nada e não muda configurações.
- **A cada pedido,** o servidor confere o código, o consentimento, a versão da política e, em perfil de menor, a autorização do responsável. Há um limite de 4.000 pedidos por dia por navegador.
- **No navegador:** o código fica no armazenamento da extensão, inacessível às páginas. O estado das abas fica só na memória da sessão e some quando o navegador fecha.
- **Permissões:** a extensão pede acesso às páginas do Greenhouse, do Lever, do Ashby e da Gupy. Nos outros sites, ela só age quando a pessoa clica no ícone ou libera aquele endereço.
- **O que sai do navegador para o Farol:** o endereço da página da vaga e o texto das perguntas; depois do envio, as respostas que ficaram no formulário, o arquivo anexado e a imagem da página de confirmação. Outros endereços visitados não saem.

### Envio pelo Gmail

- O script roda na conta Google da pessoa, com uma única permissão: enviar e-mails. Ele não lê a caixa.
- Cada pedido vai assinado com HMAC-SHA256, tem número próprio e vale por 10 minutos. O script recusa pedidos sem assinatura, vencidos ou repetidos.
- O Farol só aceita endereços `https://script.google.com/…/exec` e só segue o redirecionamento para `script.googleusercontent.com`.

### Dados sensíveis

- Perguntas sobre raça, gênero, orientação sexual, deficiência, saúde, religião, opinião política, estado civil, antecedentes e temas parecidos são reconhecidas por regras, em vários idiomas. O campo fica em branco, a pergunta não vai para a IA e a resposta que a pessoa der na página não é registrada.
- A imagem é só da página de confirmação, nunca do formulário preenchido.

### Quem recebe o quê

- **A empresa e o sistema de vagas dela** recebem o que a pessoa envia, como em qualquer candidatura. Em alguns sites, parte dos dados chega antes do Enviar: o Lever recebe o arquivo do currículo para leitura, o Greenhouse guarda o arquivo anexado e o Ashby salva cada resposta. A autorização da extensão e a política avisam disso.
- **O Google** transporta os e-mails enviados pelo script.
- **O provedor de IA** recebe só as perguntas abertas que o Farol não reconheceu, com o mesmo resumo profissional das outras tarefas.

### Respostas das empresas no e-mail

A decisão está no [ADR 0026](adr/0026-o-farol-nao-recebe-acesso-a-caixa-do-gmail.md).

- **Gmail:** quem lê é um script na conta da pessoa, com permissão só de leitura. O Farol não recebe acesso à caixa. O token do script (`farol_resposta_` seguido de 256 bits aleatórios) aparece uma vez; o banco guarda só o resumo SHA-256 e os 4 últimos caracteres. Com ele dá para enviar mensagens ao perfil e ver o que o Farol procura, inclusive os nomes das empresas e das vagas. Ele não dá acesso a mais nada.
- **Outlook:** a permissão `Mail.Read` alcança a caixa inteira. O código pede remetente, assunto e data das mensagens novas e abre só as que parecem ter relação com uma candidatura. Lixeira, enviados e rascunhos ficam de fora.
- **O que fica guardado:** só o que foi reconhecido, criptografado, com um trecho do texto. O resto é descartado na memória. Os registros do servidor e a auditoria não trazem remetente, assunto nem texto.
- **Nada muda sem a pessoa:** a mensagem é uma sugestão. Mensagem no spam, remetente não confirmado ou endereço comum em nome de uma empresa vêm com um alerta de possível golpe.
- **Sem IA:** o reconhecimento é por regras, no servidor do Farol.
- **Prazos:** sem conferência, a mensagem sai em 90 dias. Descartar apaga o conteúdo na hora e deixa por 60 dias uma impressão SHA-256, para ela não voltar. A confirmada fica com a candidatura e pode ser apagada sozinha.
- **Limites:** 300 mensagens e 200 consultas de busca por dia em cada caixa, 900 KB por envio e 10 tokens novos por hora por conta.

### Limites e menores de idade

- O Farol só envia dentro dos limites do perfil (dia, semana, fonte, operação, intervalo e horário). Três erros seguidos param os envios.
- Sem a autorização do responsável registrada, um perfil de menor não conecta a extensão, não envia pelo Gmail, não usa o modo automático e não liga o reconhecimento das respostas. Colar um e-mail continua disponível. Com ela, cada candidatura ainda precisa ser aprovada: o envio de e-mails sem confirmação não existe para menores.

## Eventos e calendário

As decisões estão nos ADRs [0017](adr/0017-eventos-de-fontes-abertas-e-da-propria-pessoa.md), [0018](adr/0018-calendario-proprio-e-assinatura-por-endereco-privado.md), [0019](adr/0019-eventos-publicos-privados-e-aviso-de-mudancas.md) e [0025](adr/0025-gravar-num-calendario-proprio-com-o-login-da-pessoa.md).

### Quem recebe o quê

| Quem | O que recebe |
| --- | --- |
| confs.tech, developers.events, Agenda Tech Brasil, Sebrae, Luma e Meetup | Nada sobre a busca. O Farol baixa a lista inteira da fonte, da cidade ou do estado e filtra aqui |
| OpenAgenda | Os critérios da busca: assunto, lugar e período |
| Tavily (opcional) | O texto da busca, mostrado na tela antes do envio. A empresa fica nos Estados Unidos e pode usar esse texto para melhorar os serviços dela. Por isso, a tela pede para não escrever dados pessoais nas palavras-chave |
| Provedor de IA (opcional) | O texto público da página do evento e o da busca, sem nenhum dado do perfil. Exige a mesma autorização de IA das outras tarefas |
| Google Agenda, Outlook ou outro calendário | Os eventos salvos, se a pessoa conectar a conta ou entregar a eles o endereço de assinatura. As entrevistas e tarefas das candidaturas, só com a opção marcada. As observações pessoais, nunca |

### Endereço de assinatura do calendário

- É um endereço `https` com 256 bits aleatórios. Quem o tiver lê os eventos salvos do perfil. As entrevistas e tarefas das candidaturas só entram se a pessoa marcar essa opção. As observações pessoais não saem.
- Aparece uma vez, na criação. O banco guarda o resumo SHA-256 e os 4 últimos caracteres.
- A pessoa pode trocar ou desligar o endereço, e o antigo para de funcionar na hora. A tela mostra a última leitura e o total de leituras.
- Limites: 1.000 leituras por dia e 10 endereços novos por hora. A resposta não fica em cache nem aparece em buscadores.

### Contas do Google e da Microsoft conectadas

- **Permissão da agenda:** no Google, alcança só os calendários criados pelo aplicativo. Na Microsoft, a menor que grava alcança todos os calendários da conta. O Farol só lê e muda o que ele criou, e a tela e a autorização dizem isso antes de conectar.
- **Permissão do e-mail:** só na Microsoft, e só para leitura (ver [Respostas das empresas no e-mail](#respostas-das-empresas-no-e-mail)). É uma autorização separada da agenda: uma não dá a outra, e cada uma tem os próprios tokens.
- **Login:** código de autorização com PKCE. O que liga a volta à ida fica num cookie criptografado, `HttpOnly`, preso à conta do Farol, que vale uma vez e por dez minutos. Uma volta sem ele é recusada.
- **Segredos:** o do aplicativo e os tokens ficam criptografados, cada um no seu contexto, e nunca chegam ao navegador nem aos registros do servidor. A rotação da `MASTER_KEY` os cobre.
- **Endereços fixos:** o servidor só fala com os endereços oficiais do Google e da Microsoft, sem seguir redirecionamento.
- **Desconectar** apaga os tokens. O Farol também devolve a autorização ao Google, se nenhuma outra conexão a usa. Na Microsoft, a pessoa a retira na página da conta dela, e a tela traz o endereço. Excluir o perfil ou a conta faz o mesmo.
- **Perfil de adolescente:** só conecta com a autorização do responsável registrada. Se ela for revogada, a gravação e a leitura param.

### Dados de outras pessoas

- O Luma e o OpenAgenda trazem o nome ou o contato de quem organiza ou cadastra o evento. O Farol não guarda esses dados.
- A descrição pública do evento é guardada como foi publicada. Num calendário `.ics` da própria pessoa, o nome do organizador também fica guardado, só no perfil dela.
- Os testes usam respostas sem dados pessoais.

### Eventos e idade

Quando o organizador informa a idade mínima, o Farol compara com a idade do perfil e avisa. A decisão de participar é da pessoa e, no caso de adolescentes, do responsável.

## Inteligência de mercado

As decisões estão nos ADRs [0020](adr/0020-numeros-de-mercado-com-fonte-data-e-confianca.md), [0021](adr/0021-ranking-de-paises-explicado-e-por-perfil.md) e [0022](adr/0022-relatorio-guarda-os-numeros-e-a-ia-so-escreve.md).

### Quem recebe o quê

| Quem | O que recebe |
| --- | --- |
| Fontes de estatísticas (Banco Mundial, OIT, Eurostat, OCDE, IBGE e outras) | Nada sobre a pessoa. O Farol baixa as mesmas tabelas para todos, num horário próprio, e filtra aqui |
| Provedor de IA (opcional) | Os quadros públicos do relatório: números, países, profissão e fontes. O ranking, o direito de trabalho, os idiomas do perfil e qualquer outra parte pessoal ficam de fora. Exige a mesma autorização de IA das outras tarefas |

### Dados do perfil usados na conta

- A nota de cada país usa os idiomas e níveis, as nacionalidades, as autorizações de trabalho, o país de residência e a idade (só para escolher entre o desemprego geral e o de jovens). A conta é feita no servidor do Farol, na hora, e a tela mostra o que pesou em cada parte.
- Não há decisão automática sobre a pessoa: a nota ordena países para ela consultar e não muda nenhuma busca nem candidatura.
- A nota não é gravada, a não ser dentro de um relatório que a pessoa cria.
- Um relatório guarda a nota, os idiomas e a situação de trabalho do perfil como estavam no dia. Ele pertence ao perfil, entra na exportação e é apagado com ele. **O PDF e a planilha levam essa parte,** e a página do relatório avisa.
- Os números do mercado são públicos e não pertencem a ninguém. As contas sobre as vagas usam só vagas públicas: as que chegam por alertas de e-mail ou por link ficam de fora.

## Avisos fora do Farol

A decisão está no [ADR 0024](adr/0024-avisos-por-canais-da-propria-pessoa.md).

### Quem recebe o quê

| Quem | O que recebe |
| --- | --- |
| Serviço de entrega do navegador (Google, Apple, Mozilla ou Microsoft) | O endereço do aparelho, o horário, a urgência e o tamanho do aviso. O texto vai criptografado até o navegador |
| Google, no envio por e-mail | O texto do aviso, como qualquer e-mail que sai do Gmail da pessoa para ela mesma |
| Telegram | O texto do aviso, que fica nos servidores dele, sem criptografia de ponta a ponta |

O modo discreto troca o texto por "Há um aviso novo para você" nos três canais.

### Proteções

- **Endereço do aparelho:** vem do navegador e poderia ser forjado. O servidor só fala com os serviços de entrega conhecidos, por HTTPS e sem seguir redirecionamento.
- **Bot do Telegram:** o token e o número da conversa ficam criptografados. A conversa só é aceita com um código de 192 bits que vale meia hora, e só numa conversa privada. As outras mensagens do bot são descartadas sem uso.
- **Link do aviso:** leva a uma página que exige a sessão da pessoa. Sem ela, pede a senha e volta ao aviso.
- **Perfil de adolescente:** sem a autorização do responsável, os avisos do perfil não saem do Farol.
- **Desligar um canal** apaga o que o Farol guardava dele (aparelhos, token e conversa) e cancela o que estava na fila.

## Trilha de auditoria

Ficam registrados: login e falhas, bloqueios, logout, 2FA, troca e redefinição de senha, sessões encerradas, criação, alteração e exclusão de perfis e itens, autorização do responsável, currículos (criação, versões, exportação, importação), documentos (envio, download, exclusão), exportação e exclusão da conta e aceite da política. Desde a Fase 2, também: operações (criação, edição, duplicação, pausa, retomada, exclusão e execução manual), chaves de API das fontes (cadastro, alteração do limite e remoção, sem o valor da chave), vagas salvas, descartadas ou registradas por link, geração e revogação do endereço de alertas e cada consentimento dado ou revogado. Desde a Fase 3: chaves de provedores de IA (cadastro, troca de modelo ou plano e remoção, sem o valor da chave), preferências de IA, tarefas de IA pedidas ou canceladas, cartas editadas ou excluídas e respostas do banco criadas, editadas ou removidas. Desde a Fase 4: candidaturas criadas, editadas, aprovadas, retiradas da fila, enviadas ou excluídas, mudanças de etapa, arquivos baixados, limites e modo automático alterados, pausas, navegadores conectados ou desconectados e o envio pelo Gmail configurado, testado ou removido, sem o conteúdo das respostas nem dos e-mails. Desde a Fase 5: eventos salvos, alterados, cadastrados, registrados por link ou excluídos, buscas na web, agendas acompanhadas ou deixadas, preferências do calendário, exportações `.ics` e o endereço de assinatura criado, trocado ou desligado. Desde a Fase 6: pesos do ranking e profissão das comparações alterados e relatórios de mercado criados, baixados ou excluídos. Desde a Fase 7: canais de aviso ligados, alterados ou desligados, aplicativos de login cadastrados ou removidos, sem o segredo, agendas conectadas, alteradas, recriadas ou desconectadas, caixas de e-mail ligadas ou desligadas e mensagens das empresas coladas, confirmadas, descartadas ou apagadas, sem remetente, assunto nem texto. A pessoa vê o próprio histórico em **Atividades**. Senhas, códigos e conteúdo de documentos nunca entram nos metadados.

## Bases legais

A política de privacidade (`/privacidade`) declara as bases legais:

- **Organizar perfis, currículos e documentos, buscar vagas quando a pessoa pede (Buscar agora), registrar vagas por link, guardar o texto de uma vaga, preparar e acompanhar candidaturas, buscar e salvar eventos, avisar das datas, comparar países e profissões e guardar relatórios:** execução de contrato ou de procedimentos preliminares (LGPD, art. 7º, V).
- **Buscas automáticas de vagas e de eventos, recebimento de alertas por e-mail e envio de dados profissionais a provedores de IA:** consentimento específico e destacado (art. 7º, I), por perfil e revogável a qualquer momento. Para a IA, o mesmo consentimento cobre a transferência internacional (art. 33, VIII).
- **Avisos fora do Farol:** consentimento específico (art. 7º, I), um para cada canal, por conta e revogável. Ele cobre a transferência internacional ao serviço de entrega, ao Google ou ao Telegram (art. 33, VIII).
- **Gravação no Google Agenda e no Outlook:** consentimento específico (art. 7º, I), um para cada serviço, por perfil e revogável. Ele cobre a transferência internacional ao Google ou à Microsoft (art. 33, VIII).
- **Reconhecimento das respostas no Gmail e no Outlook:** consentimento específico (art. 7º, I), um para cada serviço, por perfil e revogável. As mensagens têm dados de quem escreve pela empresa, tratados só para acompanhar a candidatura.
- **Extensão do navegador, envio pelo Gmail e modo automático:** consentimento específico (art. 7º, I), um para cada, por perfil e revogável. O envio a uma empresa de outro país acontece a pedido da pessoa, para uma contratação do interesse dela (art. 33, IX).
- **Segurança da conta, prevenção a fraudes e auditoria:** legítimo interesse e dever de segurança (art. 7º, IX, e art. 46).

As fontes de vagas e de eventos recebem no máximo os critérios da busca (palavras-chave, locais e período), nunca dados do perfil. O Farol não grava o texto de uma pesquisa avulsa de vagas: por dois dias, fica só uma impressão (SHA-256) de cada consulta feita, para não repeti-la. As palavras fazem parte do endereço da página, como nas buscas de eventos. Por isso ficam no histórico do navegador e nos registros da hospedagem, que a Vercel guarda por [1 hora no plano gratuito](https://vercel.com/docs/logs/runtime). As estatísticas de mercado não recebem nada. Os alertas por e-mail fazem o caminho inverso: saem da conta Google da pessoa e chegam ao Farol. Os provedores de IA recebem só dados profissionais, com a chave da própria conta e a autorização do perfil (ver [Inteligência artificial](#inteligência-artificial)). Cada integração futura vai informar quais dados envia e onde são processados, inclusive em caso de transferência internacional (art. 33).

## Direitos do titular (LGPD, art. 18)

| Direito | Como funciona |
| --- | --- |
| Acesso e portabilidade | Configurações → Privacidade → Exportar dados: um JSON (`farol-export/1`) com conta, perfis (dados de contato já decifrados), currículos e versões, lista de documentos, operações de busca e suas execuções, vagas encontradas com a elegibilidade, contadores dos alertas por e-mail, situação das chaves de fontes e de IA, preferências de IA, análises, cartas, respostas do banco, tarefas e chamadas de IA, candidaturas (respostas, e-mails, mensagens das empresas, envios, histórico, lembretes e lista de arquivos com a impressão SHA-256), limites, navegadores conectados, eventos salvos (com observações e lembretes), cadastrados e encontrados, páginas da web, agendas e preferências do calendário, profissão, pesos e relatórios de mercado, agendas conectadas (serviço, opções, última gravação e lista de compromissos), caixas de e-mail ligadas (serviço, datas e contadores), consentimentos, notificações com os envios de cada uma, canais e escolhas dos avisos e histórico. Não inclui senha, segredo do autenticador, códigos de recuperação, chaves de API, os tokens dos scripts do Gmail, o código da extensão, o segredo do envio por e-mail, o endereço de assinatura, os endereços das agendas `.ics`, o endereço dos aparelhos, o token do bot, o segredo dos aplicativos de login nem os tokens das contas conectadas. Os arquivos são baixados um a um, em Documentos e em cada candidatura |
| Correção | Edição direta de cada dado no perfil |
| Eliminação | Configurações → Privacidade → Excluir conta: com senha e confirmação, remove todos os dados e arquivos, inclusive operações, vagas encontradas, vagas de canais privados, chaves de API, alertas por e-mail, candidaturas com os arquivos enviados, eventos salvos e cadastrados, agendas, relatórios de mercado e tudo o que a IA gerou ou registrou. Uma candidatura, um evento ou um relatório também pode ser excluído sozinho. O que a empresa já recebeu está com ela, e o pedido de exclusão é feito a ela. As vagas, os eventos públicos e as estatísticas continuam, porque não pertencem a ninguém. Fica só um registro anônimo de que uma conta foi excluída, sem e-mail, IP ou navegador |
| Informação | Política de privacidade pública em `/privacidade`, com a versão vigente |
| Revogação do consentimento | A autorização do responsável pode ser revogada no perfil. As buscas automáticas (de vagas e de eventos, uma autorização para cada), os alertas por e-mail, o uso de IA, a extensão, o envio pelo Gmail e o modo automático são revogados em Configurações → Privacidade, por perfil, com efeito imediato. Revogar o uso de IA cancela as tarefas na fila do perfil; o que já foi gerado continua salvo e pode ser excluído. Revogar a extensão desconecta os navegadores; revogar o envio pelo Gmail apaga o segredo e cancela os e-mails que ainda não saíram. Revogar a gravação numa agenda desconecta a conta, e o que já foi gravado continua lá. Revogar o reconhecimento das respostas faz o script ser recusado ou apaga a autorização do Outlook; as mensagens que ainda não foram conferidas continuam em Candidaturas, a não ser que a pessoa desligue pela tela da integração e marque a opção de apagá-las. Os avisos no celular, por e-mail e no Telegram são revogados na mesma tela, para a conta inteira |
| Demais pedidos | Anonimização, bloqueio e informação sobre compartilhamento são pedidos ao operador da instalação |

## Consentimento

- No primeiro acesso, e sempre que a política mudar de versão (hoje `2026-12-26.3`), a pessoa precisa aceitá-la em `/consentimento` antes de usar a plataforma. Quem já tinha aceitado uma versão anterior vê só o que mudou desde ela. O aceite fica registrado com data e versão. Ninguém aceita em nome de outra pessoa.
- A versão `2026-12-21` incluiu na política as buscas de vagas, os alertas por e-mail, o registro por link e o uso de IA, com o que cada um envia, a transferência internacional e os prazos de guarda dos registros de IA. A versão `2026-12-22` incluiu a leitura de currículo com IA na importação. A versão `2026-12-22.2` incluiu as candidaturas: o que fica registrado, a extensão, o envio pelo Gmail, o modo automático, os dados sensíveis e os prazos. A versão `2026-12-22.3` incluiu os eventos e o calendário, a busca na web pela Tavily, a leitura de páginas de eventos pela IA e a assinatura do calendário por outros aplicativos. A versão `2026-12-23` incluiu a inteligência de mercado: os dados do perfil usados na nota dos países, os relatórios e o que a IA recebe deles. A versão `2026-12-23.2` acrescentou oito fontes de vagas; a `2026-12-23.3`, os avisos fora do Farol; a `2026-12-23.4`, a gravação no Google Agenda e no Outlook; a `2026-12-23.5`, o reconhecimento das respostas das empresas por e-mail; a `2026-12-23.6`, os provedores novos de IA e o servidor próprio; a `2026-12-25`, o objetivo das operações de busca; a `2026-12-26`, a pesquisa avulsa de vagas e a menção à hospedagem e ao banco de dados; a `2026-12-26.2`, o IEL Carreiras e a comparação da escolaridade pedida com a formação do perfil; e a `2026-12-26.3`, as vagas da ONU e o texto da vaga colado pela pessoa.
- Enquanto a política não for aceita, a exportação de currículos é recusada (403). A exportação da conta e o download de documentos continuam disponíveis, porque são direitos do titular.
- **Buscas automáticas** (`automated_search`, versão `2026-12`): pedidas na primeira operação automática de cada perfil. O texto aceito fica gravado junto com o consentimento. Autorizar um perfil não autoriza outro, mesmo na mesma conta. Revogar pausa na hora todas as buscas automáticas do perfil; as operações continuam salvas e podem ser executadas à mão.
- **Buscas automáticas de eventos** (`automated_event_search`, versão `2026-12`): pedidas na primeira operação automática de eventos. É uma autorização separada da de vagas: dar ou revogar uma não muda a outra.
- **Alertas por e-mail** (`email_alerts`, versão `2026-12`): pedidos ao gerar o endereço de alertas. Revogar apaga o token na hora.
- **Uso de IA** (`ai_processing`, versão `2026-12.2`): pedido na primeira tarefa de IA de cada perfil, na própria tela, ou em Configurações → Privacidade. O texto aceito lista o que é e o que nunca é enviado e informa a transferência internacional. Revogar interrompe na hora novos envios do perfil e cancela as tarefas na fila.
- **Extensão do navegador** (`browser_extension`), **envio pelo Gmail** (`email_sending`) **e modo automático** (`automation`), versão `2026-12`: pedidos na tela em que cada recurso é ligado, com o texto aceito gravado. Um não autoriza o outro. Revogar desconecta os navegadores, apaga o segredo do envio e cancela os e-mails na fila, ou desliga o modo automático.
- **Avisos fora do Farol** (`notice_push`, `notice_email` e `notice_telegram`), versão `2026-12`: pedidos ao ligar cada canal, para a conta inteira. O texto diz por onde o aviso passa e quem consegue ler.
- **Gravação em agendas** (`calendar_google` e `calendar_microsoft`), versão `2026-12`: pedidas ao conectar cada conta, por perfil. O texto diz o que vai, o que nunca vai e até onde a permissão alcança.
- **Respostas das empresas** (`mailbox_google` e `mailbox_microsoft`), versão `2026-12`: pedidas ao ligar cada caixa, por perfil. O texto diz o que é lido, o que é guardado e que nada muda sem confirmação.

## Adolescentes

- O perfil de quem tem menos de 18 anos é identificado pela idade calculada. A interface pede o nome e o contato do responsável legal e a autorização dele para o tratamento dos dados (LGPD, art. 14). A autorização fica registrada como consentimento versionado, com data, e pode ser revogada.
- O tratamento considera o melhor interesse do adolescente (LGPD, art. 14, e Enunciado CD/ANPD nº 1/2023) e o ECA Digital (Lei 15.211/2025, em vigor desde 17/03/2026). O Farol não exibe publicidade, não cria perfis comportamentais para fins comerciais, não vende nem cede dados e coleta só o necessário. Só saem os envios que a pessoa pede ou autoriza.
- Antes de oferecer o Farol como produto a outras famílias, recomenda-se uma revisão jurídica das obrigações do ECA Digital para fornecedores de serviços digitais.
- As oportunidades são filtradas pelas regras trabalhistas da idade (ver [05 — Regras de elegibilidade](05-elegibilidade.md)).
- Sem a autorização do responsável registrada no perfil, um perfil de adolescente não ativa buscas automáticas (de vagas ou de eventos), alertas por e-mail nem IA, e não conecta o Google Agenda, o Outlook nem a leitura das respostas no Gmail. A busca manual, o calendário e os lembretes continuam disponíveis, e as vagas aparecem com as regras trabalhistas da idade.
- Nas tarefas de IA de um perfil de adolescente, o pedido manda priorizar aprendizagem, estágio e programas para jovens, não tratar uma vaga como adequada só porque o anúncio diz que não exige experiência, lembrar que a candidatura depende do responsável e não incluir informação pessoal desnecessária.
- Nas candidaturas, o adolescente pode preparar tudo e registrar o que enviou com o responsável. A extensão, o envio pelo Gmail e o modo automático só funcionam com a autorização registrada, e nenhuma candidatura sai sem aprovação.

## Credenciais de terceiros

- O Farol não guarda senhas de plataformas externas. Os alertas, o envio de candidaturas e o reconhecimento das respostas no Gmail usam scripts na conta Google da própria pessoa, sem acesso do Farol à caixa. A extensão usa a sessão que a pessoa já tem em cada site.
- Para gravar no Google Agenda ou no Outlook, a pessoa entra na conta dela, no site do Google ou da Microsoft, e autoriza só o calendário (OAuth). Para as respostas no Outlook, autoriza a leitura do e-mail do mesmo jeito. O Farol não vê a senha. Para só ver o calendário em outro aplicativo, basta entregar a ele um endereço privado, sem conectar conta.
- As chaves de API das fontes (Fase 2) e da busca na web (Fase 5) são guardadas criptografadas, nunca voltam para o navegador e aparecem só com os 4 últimos caracteres. Cada conta define um limite diário, que não passa do plano gratuito da fonte.
- As chaves de provedores de IA (Fases 3 e 7) seguem o mesmo modelo e são conferidas com o provedor antes de serem salvas. O gasto delas fica limitado pelo limite mensal da conta.
