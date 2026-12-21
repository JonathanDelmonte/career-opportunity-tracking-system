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

## Criptografia

- **Chave mestra** (`MASTER_KEY`, 32 bytes): dela saem, por HKDF-SHA256, três chaves independentes: uma para campos, uma para arquivos e uma para HMAC.
- **Campos sensíveis:** contato, telefone, endereço, contato do responsável e segredo do autenticador usam AES-256-GCM com IV aleatório. Cada valor fica ligado ao seu contexto por dados autenticados (AAD), como o campo e o perfil. Um valor copiado para outro registro não decifra. Formato: `v1.<chave>.<iv>.<tag>.<cifra>`.
- **Chaves de API das fontes** (Adzuna, Jooble, Himalayas): AES-256-GCM, com a conta e a fonte como contexto. A chave nunca volta para o navegador; a tela mostra só os 4 últimos caracteres.
- **Arquivos:** documentos e currículos importados são criptografados com AES-256-GCM antes de chegar ao disco ou ao banco, com a chave de armazenamento como contexto. Um conteúdo copiado de um arquivo para outro não decifra. O tipo real do arquivo é conferido pelos bytes iniciais: só PDF, DOCX, PNG e JPEG são aceitos. Em servidor próprio, o limite é de 10 MB por arquivo e 500 MB por conta. Na Vercel, é de 4 MB por arquivo, por causa do limite de 4,5 MB por requisição, e de 100 MB por conta, porque os arquivos ocupam o espaço do banco.
- **Rotação da chave mestra:** a chave antiga vai para `MASTER_KEY_PREVIOUS` e a nova para `MASTER_KEY`. Os dados continuam legíveis durante a troca, e `npm run keys:rotate` recriptografa tudo com a chave nova (ver [09 — Operação](09-operacao.md) e [ADR 0004](adr/0004-criptografia-aes-gcm-hkdf.md)).
- **Perda da chave:** sem a `MASTER_KEY`, os dados criptografados ficam irrecuperáveis. Guarde a chave fora do servidor e separada dos backups do banco.

## Proteções da aplicação web

- Política de segurança de conteúdo (CSP) com nonce por requisição. Sem scripts de terceiros.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` sem câmera, microfone, localização nem pagamento, e `Cross-Origin-Opener-Policy: same-origin`.
- `X-Frame-Options: SAMEORIGIN` e `frame-ancestors 'self'`: a página só pode ser incorporada por ela mesma, o que a prévia de PDF do currículo exige.
- HSTS de dois anos em produção.
- As Server Actions do Next.js verificam a origem da requisição. Os redirecionamentos depois do login só aceitam caminhos internos (`src/lib/safe-next.ts`).

## Buscas e páginas externas

- **O que sai do Farol:** as fontes recebem só os critérios da operação (palavras-chave, países e cidades). Nenhum dado do perfil é enviado. As requisições se identificam com um `User-Agent` genérico (`Farol/0.2 (busca de vagas)`), sem e-mail nem endereço da instalação.
- **Leitura de links registrados** (`src/lib/safe-fetch.ts`), com proteção contra SSRF:
  - só `http` e `https`, nas portas 80 e 443;
  - o endereço é resolvido na hora da conexão, e qualquer endereço interno é recusado: rede local, loopback, link-local, CGNAT, faixas de documentação, multicast, NAT64, 6to4 e Teredo. Isso também barra a troca de DNS entre a checagem e a conexão (DNS rebinding);
  - cada redirecionamento é checado de novo, até 4;
  - limite de 10 segundos e 2 MB, e só páginas HTML;
  - até 30 registros por hora por conta;
  - sites que proíbem leitura automatizada ou exigem login (LinkedIn, Indeed, Glassdoor, Facebook, Instagram, X) não são abertos.
- **Rodada do agendador** (`/api/v1/tarefas/busca`): exige `Authorization: Bearer <CRON_SECRET>`, comparado em tempo constante. Sem `CRON_SECRET` configurado, a rota responde 503 e não faz nada. A resposta traz só contagens, sem dados pessoais.

## Alertas por e-mail

- O script roda na conta Google da própria pessoa. O Farol não recebe senha nem acesso à caixa de e-mail: recebe só os alertas de vagas que o script encontra (ver [ADR 0010](adr/0010-alertas-por-email-com-apps-script.md)).
- Cada perfil tem um token próprio (`farol_alerta_` seguido de 256 bits aleatórios). Ele aparece uma única vez, dentro do script gerado. O banco guarda só o resumo SHA-256 e os 4 últimos caracteres, para identificação.
- Gerar um token novo invalida o anterior. Desativar os alertas apaga o token: o script passa a receber 401 na hora. As vagas já recebidas continuam no perfil.
- O Farol extrai de cada alerta só as vagas (endereço, título e o resumo que o alerta traz) e descarta o resto do e-mail, sem guardar.
- Limites: 2,5 MB por e-mail, 300 e-mails por dia por perfil e 10 tokens novos por hora por conta.

## Trilha de auditoria

Ficam registrados: login e falhas, bloqueios, logout, 2FA, troca e redefinição de senha, sessões encerradas, criação, alteração e exclusão de perfis e itens, autorização do responsável, currículos (criação, versões, exportação, importação), documentos (envio, download, exclusão), exportação e exclusão da conta e aceite da política. Desde a Fase 2, também: operações (criação, edição, duplicação, pausa, retomada, exclusão e execução manual), chaves de API das fontes (cadastro, alteração do limite e remoção, sem o valor da chave), vagas salvas, descartadas ou registradas por link, geração e revogação do endereço de alertas e cada consentimento dado ou revogado. A pessoa vê o próprio histórico em **Atividades**. Senhas, códigos e conteúdo de documentos nunca entram nos metadados.

## Bases legais

A política de privacidade (`/privacidade`) declara as bases legais:

- **Organizar perfis, currículos e documentos, buscar vagas quando a pessoa pede (Buscar agora) e registrar vagas por link:** execução de contrato ou de procedimentos preliminares (LGPD, art. 7º, V).
- **Buscas automáticas e recebimento de alertas por e-mail (Fase 2), e envio de dados a provedores de IA (Fase 3):** consentimento específico e destacado (art. 7º, I), por perfil e revogável a qualquer momento.
- **Segurança da conta, prevenção a fraudes e auditoria:** legítimo interesse e dever de segurança (art. 7º, IX, e art. 46).

Na versão atual, nenhum dado pessoal é enviado a serviços externos. As fontes de vagas recebem só os critérios das operações (palavras-chave e locais). Os alertas por e-mail fazem o caminho inverso: saem da conta Google da pessoa e chegam ao Farol. Cada integração futura vai informar quais dados envia e onde são processados, inclusive em caso de transferência internacional (art. 33).

## Direitos do titular (LGPD, art. 18)

| Direito | Como funciona |
| --- | --- |
| Acesso e portabilidade | Configurações → Privacidade → Exportar dados: um JSON (`farol-export/1`) com conta, perfis (dados de contato já decifrados), currículos e versões, lista de documentos, operações de busca e suas execuções, vagas encontradas com a elegibilidade, contadores dos alertas por e-mail, situação das chaves de fontes, consentimentos, notificações e histórico. Não inclui senha, segredo do autenticador, códigos de recuperação, chaves de API nem o token dos alertas. Os arquivos são baixados um a um em Documentos |
| Correção | Edição direta de cada dado no perfil |
| Eliminação | Configurações → Privacidade → Excluir conta: com senha e confirmação, remove todos os dados e arquivos, inclusive operações, vagas encontradas, vagas de canais privados, chaves de API e alertas por e-mail. As vagas públicas continuam, porque não pertencem a ninguém. Fica só um registro anônimo de que uma conta foi excluída, sem e-mail, IP ou navegador |
| Informação | Política de privacidade pública em `/privacidade`, com a versão vigente |
| Revogação do consentimento | A autorização do responsável pode ser revogada no perfil. As buscas automáticas e os alertas por e-mail são revogados em Configurações → Privacidade, por perfil, com efeito imediato. O consentimento para IA (Fase 3) seguirá o mesmo modelo |
| Demais pedidos | Anonimização, bloqueio e informação sobre compartilhamento são pedidos ao operador da instalação |

## Consentimento

- No primeiro acesso, e sempre que a política mudar de versão (hoje `2026-12`), a pessoa precisa aceitá-la em `/consentimento` antes de usar a plataforma. O aceite fica registrado com data e versão. Ninguém aceita em nome de outra pessoa.
- Enquanto a política não for aceita, a exportação de currículos é recusada (403). A exportação da conta e o download de documentos continuam disponíveis, porque são direitos do titular.
- **Buscas automáticas** (`automated_search`, versão `2026-12`): pedidas na primeira operação automática de cada perfil. O texto aceito fica gravado junto com o consentimento. Autorizar um perfil não autoriza outro, mesmo na mesma conta. Revogar pausa na hora todas as buscas automáticas do perfil; as operações continuam salvas e podem ser executadas à mão.
- **Alertas por e-mail** (`email_alerts`, versão `2026-12`): pedidos ao gerar o endereço de alertas. Revogar apaga o token na hora.
- Os consentimentos de candidaturas (Fase 4) e de envio de dados à IA (Fase 3) seguirão o mesmo modelo: por perfil, com o texto registrado e revogáveis.

## Adolescentes

- O perfil de quem tem menos de 18 anos é identificado pela idade calculada. A interface pede o nome e o contato do responsável legal e a autorização dele para o tratamento dos dados (LGPD, art. 14). A autorização fica registrada como consentimento versionado, com data, e pode ser revogada.
- O tratamento considera o melhor interesse do adolescente (LGPD, art. 14, e Enunciado CD/ANPD nº 1/2023) e o ECA Digital (Lei 15.211/2025, em vigor desde 17/03/2026). O Farol não exibe publicidade, não cria perfis comportamentais para fins comerciais, não compartilha dados com terceiros e coleta só o necessário.
- Antes de oferecer o Farol como produto a outras famílias, recomenda-se uma revisão jurídica das obrigações do ECA Digital para fornecedores de serviços digitais.
- As oportunidades são filtradas pelas regras trabalhistas da idade (ver [05 — Regras de elegibilidade](05-elegibilidade.md)).
- Sem a autorização do responsável registrada no perfil, um perfil de adolescente não ativa buscas automáticas nem alertas por e-mail (Fase 2). A busca manual continua disponível, e as vagas aparecem com as regras trabalhistas da idade.
- Candidaturas de um perfil de adolescente vão exigir a autorização do responsável (Fase 4).

## Credenciais de terceiros

- O Farol não guarda senhas de plataformas externas. Os alertas por e-mail usam um script na conta Google da própria pessoa, sem OAuth e sem acesso do Farol à caixa. As integrações futuras usarão OAuth ou o mecanismo oficial da plataforma.
- As chaves de API das fontes (Fase 2) são guardadas criptografadas, nunca voltam para o navegador e aparecem só com os 4 últimos caracteres. Cada conta define um limite diário, que não passa do plano gratuito da fonte. As chaves de provedores de IA (Fase 3) seguirão o mesmo modelo.
