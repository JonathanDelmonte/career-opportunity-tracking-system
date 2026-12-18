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

## Criptografia

- **Chave mestra** (`MASTER_KEY`, 32 bytes): dela saem, por HKDF-SHA256, três chaves independentes: uma para campos, uma para arquivos e uma para HMAC.
- **Campos sensíveis:** contato, telefone, endereço, contato do responsável e segredo do autenticador usam AES-256-GCM com IV aleatório. Cada valor fica ligado ao seu contexto por dados autenticados (AAD), como o campo e o perfil. Um valor copiado para outro registro não decifra. Formato: `v1.<chave>.<iv>.<tag>.<cifra>`.
- **Arquivos:** documentos e currículos importados são criptografados com AES-256-GCM antes de chegar ao disco ou ao banco, com a chave de armazenamento como contexto. Um conteúdo copiado de um arquivo para outro não decifra. O tipo real do arquivo é conferido pelos bytes iniciais: só PDF, DOCX, PNG e JPEG são aceitos. Em servidor próprio, o limite é de 10 MB por arquivo e 500 MB por conta. Na Vercel, é de 4 MB por arquivo, por causa do limite de 4,5 MB por requisição, e de 100 MB por conta, porque os arquivos ocupam o espaço do banco.
- **Rotação da chave mestra:** a chave antiga vai para `MASTER_KEY_PREVIOUS` e a nova para `MASTER_KEY`. Os dados continuam legíveis durante a troca, e `npm run keys:rotate` recriptografa tudo com a chave nova (ver [09 — Operação](09-operacao.md) e [ADR 0004](adr/0004-criptografia-aes-gcm-hkdf.md)).
- **Perda da chave:** sem a `MASTER_KEY`, os dados criptografados ficam irrecuperáveis. Guarde a chave fora do servidor e separada dos backups do banco.

## Proteções da aplicação web

- Política de segurança de conteúdo (CSP) com nonce por requisição. Sem scripts de terceiros.
- `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` sem câmera, microfone, localização nem pagamento, e `Cross-Origin-Opener-Policy: same-origin`.
- `X-Frame-Options: SAMEORIGIN` e `frame-ancestors 'self'`: a página só pode ser incorporada por ela mesma, o que a prévia de PDF do currículo exige.
- HSTS de dois anos em produção.
- As Server Actions do Next.js verificam a origem da requisição. Os redirecionamentos depois do login só aceitam caminhos internos (`src/lib/safe-next.ts`).

## Trilha de auditoria

Ficam registrados: login e falhas, bloqueios, logout, 2FA, troca e redefinição de senha, sessões encerradas, criação, alteração e exclusão de perfis e itens, autorização do responsável, currículos (criação, versões, exportação, importação), documentos (envio, download, exclusão), exportação e exclusão da conta e aceite da política. A pessoa vê o próprio histórico em **Atividades**. Senhas, códigos e conteúdo de documentos nunca entram nos metadados.

## Bases legais

A política de privacidade (`/privacidade`) declara as bases legais:

- **Organizar perfis, currículos e documentos e, nas próximas fases, buscar e acompanhar oportunidades a pedido do titular:** execução de contrato ou de procedimentos preliminares (LGPD, art. 7º, V).
- **Operações automatizadas, envio de dados a provedores de IA e acesso à caixa de e-mail (fases futuras):** consentimento específico e destacado (art. 7º, I), revogável a qualquer momento.
- **Segurança da conta, prevenção a fraudes e auditoria:** legítimo interesse e dever de segurança (art. 7º, IX, e art. 46).

Na versão atual nenhum dado é enviado a serviços externos. Cada integração futura vai informar quais dados envia e onde são processados, inclusive em caso de transferência internacional (art. 33).

## Direitos do titular (LGPD, art. 18)

| Direito | Como funciona |
| --- | --- |
| Acesso e portabilidade | Configurações → Privacidade → Exportar dados: um JSON (`farol-export/1`) com conta, perfis (dados de contato já decifrados), currículos e versões, lista de documentos, consentimentos, notificações e histórico. Não inclui senha, segredo do autenticador nem códigos de recuperação. Os arquivos são baixados um a um em Documentos |
| Correção | Edição direta de cada dado no perfil |
| Eliminação | Configurações → Privacidade → Excluir conta: com senha e confirmação, remove todos os dados e arquivos. Fica só um registro anônimo de que uma conta foi excluída, sem e-mail, IP ou navegador |
| Informação | Política de privacidade pública em `/privacidade`, com a versão vigente |
| Revogação do consentimento | A autorização do responsável pode ser revogada no perfil. Os consentimentos das fases futuras (operações automáticas, IA, e-mail) também poderão ser revogados a qualquer momento |
| Demais pedidos | Anonimização, bloqueio e informação sobre compartilhamento são pedidos ao operador da instalação |

## Consentimento

- No primeiro acesso, e sempre que a política mudar de versão (hoje `2026-12`), a pessoa precisa aceitá-la em `/consentimento` antes de usar a plataforma. O aceite fica registrado com data e versão. Ninguém aceita em nome de outra pessoa.
- Enquanto a política não for aceita, a exportação de currículos é recusada (403). A exportação da conta e o download de documentos continuam disponíveis, porque são direitos do titular.
- Operações automatizadas (Fases 2 a 4) exigirão um consentimento próprio, por perfil e por tipo de operação, com limites definidos pela pessoa.

## Adolescentes

- O perfil de quem tem menos de 18 anos é identificado pela idade calculada. A interface pede o nome e o contato do responsável legal e a autorização dele para o tratamento dos dados (LGPD, art. 14). A autorização fica registrada como consentimento versionado, com data, e pode ser revogada.
- O tratamento considera o melhor interesse do adolescente (LGPD, art. 14, e Enunciado CD/ANPD nº 1/2023) e o ECA Digital (Lei 15.211/2025, em vigor desde 17/03/2026). O Farol não exibe publicidade, não cria perfis comportamentais para fins comerciais, não compartilha dados com terceiros e coleta só o necessário.
- Antes de oferecer o Farol como produto a outras famílias, recomenda-se uma revisão jurídica das obrigações do ECA Digital para fornecedores de serviços digitais.
- As oportunidades são filtradas pelas regras trabalhistas da idade (ver [05 — Regras de elegibilidade](05-elegibilidade.md)).
- Candidaturas e operações automáticas de um perfil de adolescente vão exigir a autorização do responsável (Fase 4).

## Credenciais de terceiros

- O Farol não guarda senhas de plataformas externas. Quando uma integração existir, ela usará OAuth ou o mecanismo oficial da plataforma.
- Chaves de API de provedores de IA e de fontes serão guardadas criptografadas, nunca devolvidas ao navegador e mostradas só com os últimos caracteres (Fases 2 e 3).
