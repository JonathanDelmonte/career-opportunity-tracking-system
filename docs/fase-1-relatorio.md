# Relatório da Fase 1 — Fundação

Dezembro de 2026.

## O que foi desenvolvido

**Contas e acesso**
- Cadastro, em que a primeira conta vira administradora e o cadastro fica fechado em seguida.
- Login com Argon2id, limite de tentativas e bloqueio temporário.
- Verificação em duas etapas (TOTP) com códigos de recuperação.
- Sessões no banco, que a pessoa pode ver e encerrar.
- Troca de senha e aceite da política de privacidade no primeiro acesso.
- Comandos de administração: `user:create`, `user:reset`, `keys:generate` e `keys:rotate`.

**Perfis independentes**
- Vários perfis por conta, com um perfil ativo.
- Dados pessoais, com contato, telefone, endereço e contato do responsável criptografados.
- Formação, experiências, competências com evidência e grupos, idiomas, projetos e certificações.
- Nacionalidades, autorizações de trabalho, preferências e instruções permanentes.
- Idade sempre calculada, autorização do responsável para menores e indicador de completude.

**Regras de elegibilidade**
- Trabalho de menores no Brasil (aprendiz, estágio, emprego, PJ, voluntariado) e na UE.
- Direitos de trabalho por cidadania (UE, EEE, Suíça, Mercosul), com alerta para o Reino Unido.
- Base legal citada em cada resultado (ver [05](05-elegibilidade.md)).

**Currículos**
- Currículo principal gerado a partir do perfil, além de variações.
- Três modelos visuais (Profissional, Clássico e Moderno) e rótulos em seis idiomas.
- Prévia, versões imutáveis e exportação em PDF e DOCX.
- Importação de PDF ou DOCX com revisão antes de aplicar ao perfil.

**Documentos**
- Envio com verificação do tipo real do arquivo e criptografia.
- Download, exclusão e cota por conta.

**Interface**
- Tema escuro e visão geral com indicadores reais: completude do perfil, currículos, documentos, notificações e atividade recente.
- Histórico de atividades e central de notificações.
- Navegação completa. As páginas das fases futuras informam que o módulo ainda não está disponível.

**Privacidade**
- Exportação dos dados em JSON e exclusão definitiva da conta.
- Política de privacidade pública.

**Plataforma**
- Verificação de saúde (`/api/health`), registros estruturados e cabeçalhos de segurança.
- Rotação completa da chave mestra.

**Documentação e testes**
- Esta pasta `docs/` e testes automatizados unitários e de integração.

## O que está funcionando

Verificado nesta fase:

- `npm run typecheck` e `npm run lint` sem erros nem avisos.
- **66 testes unitários** (8 arquivos), aprovados. Cobrem criptografia, datas, elegibilidade, direitos de trabalho, TOTP, importação de currículo e a proteção do banco de testes.
- **25 testes de integração** (6 arquivos), aprovados, com PostgreSQL de verdade. Cobrem cadastro e login, bloqueio, 2FA, sessões, consentimento, redefinição pelo administrador, isolamento entre contas, criptografia no banco, documentos, exportação de currículo, exportação e exclusão da conta e rotação de chaves.
- `npm run build` aprovado (43 rotas).
- **Teste de ponta a ponta no build de produção:** 35 de 35 verificações aprovadas, num banco descartável, sem erros no navegador. Verificou cabeçalhos de segurança, cookie, cadastro, perfil, dados pessoais, experiência, painel, PDF de uma página, DOCX, documento criptografado, ativação do 2FA com os códigos visíveis, login com TOTP, exportação sem segredos, conta criada pela linha de comando, exigência de consentimento, acesso cruzado (404), desativação do 2FA, histórico e exclusão da conta.

Correções feitas durante a verificação:

- Os códigos de recuperação do 2FA sumiam da tela logo após a ativação.
- Os códigos de recuperação deixariam de funcionar depois de uma rotação da chave mestra.
- A exportação de currículo não exigia o aceite da política.
- O tamanho mínimo de senha era diferente entre o cadastro e a troca de senha.

## Como testar

1. Siga a [primeira instalação](09-operacao.md#primeira-instalação) e abra `http://localhost:3000`.
2. Cadastre a primeira conta e aceite a política de privacidade.
3. Em **Perfis**, preencha os dados ou use **Currículos → Importar** com um currículo em PDF ou DOCX. Revise os dados encontrados antes de aplicar.
4. Informe a data de nascimento e as nacionalidades. Confira a elegibilidade na página do perfil e os direitos de trabalho em Nacionalidades.
5. Em **Currículos**, escolha o modelo e o idioma, veja a prévia e exporte PDF e DOCX.
6. Em **Configurações → Segurança**, ative o 2FA, guarde os códigos e entre de novo.
7. Em **Configurações → Privacidade**, exporte os dados.
8. Rode os testes:

   ```bash
   npm test
   ```

   ```bash
   npm run test:integration
   ```

   Os testes de integração precisam de um banco com "test" no nome (ver [09](09-operacao.md#testes-e-verificações)).

## Quais integrações estão conectadas

**Nenhuma integração externa.** A Fase 1 não envia dados a terceiros: a geração de PDF e DOCX e a leitura de currículos importados acontecem no próprio servidor. Não há fontes de vagas, IA, e-mail nem calendário conectados. As páginas correspondentes mostram isso claramente.

## Quais limitações permanecem

- **Armazenamento só em disco local.** A hospedagem serverless precisa do driver compatível com S3 ou R2, que ainda não existe.
- **Sem envio de e-mail.** A redefinição de senha é feita pelo administrador com `npm run user:reset`.
- **Sem implantação.** A aplicação ainda não está hospedada. Falta escolher o cenário (ver [07 — Custos](07-custos.md)).
- **O teste de ponta a ponta não está versionado:** foi executado por um script fora do repositório. Ele vai virar uma suíte Playwright no repositório.
- **A importação de currículo é heurística.** Ela funciona bem com currículos de texto, mas a revisão antes de aplicar é obrigatória. PDFs escaneados como imagem não são lidos, porque não há OCR.
- **As fases 2 a 7 não começaram:** operações, conectores, IA, candidaturas, eventos, inteligência de mercado e integrações externas.

## Quais são os próximos passos

1. Escolher a hospedagem: gratuita e pessoal (Vercel, Neon e R2), comercial ou VPS própria.
2. Implementar o driver S3/R2 ou o Docker, conforme a escolha, e implantar com backups.
3. Criar as contas na instalação definitiva e preencher os perfis.
4. Versionar a suíte de ponta a ponta (Playwright).
5. Importar um perfil a partir de um arquivo `farol-export/1`.
6. Iniciar a Fase 2: operações, primeiros conectores (Adzuna, Jooble, Remotive, Arbeitnow, Himalayas e quadros de ATS), normalização, deduplicação, fila e histórico.
