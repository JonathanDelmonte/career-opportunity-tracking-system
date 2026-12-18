# Relatório da Fase 1 — Fundação

Dezembro de 2026.

## O que foi desenvolvido

**Contas e acesso**
- Cadastro, em que a primeira conta vira administradora. Depois dela, o cadastro fica fechado ou passa a exigir código de convite.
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

- **Arquivos no banco na Vercel:** até 4 MB por arquivo e 100 MB por conta. Volumes maiores vão precisar do driver compatível com S3 ou R2, que ainda não existe.
- **Sem envio de e-mail.** A redefinição de senha é feita pelo administrador com `npm run user:reset`.
- **Implantação pendente do lado do dono.** O código está pronto para a Vercel com banco Neon, sem custo (ver [10 — Implantação gratuita](10-implantacao-gratuita.md)). Criar as contas nesses serviços e conectar o repositório depende de quem é dono do projeto. O plano gratuito da Vercel é só para uso pessoal.
- **Sem backup automático na hospedagem gratuita.** O `pg_dump` periódico e a exportação de dados de cada pessoa são manuais.
- **O teste de ponta a ponta não está versionado:** foi executado por um script fora do repositório. Ele vai virar uma suíte Playwright no repositório.
- **A importação de currículo é heurística.** Ela funciona bem com currículos de texto, mas a revisão antes de aplicar é obrigatória. PDFs escaneados como imagem não são lidos, porque não há OCR.
- **As fases 2 a 7 não começaram:** operações, conectores, IA, candidaturas, eventos, inteligência de mercado e integrações externas.

## Quais são os próximos passos

1. Publicar na Vercel com Neon seguindo o [passo a passo](10-implantacao-gratuita.md).
2. Criar as contas com o código de convite e preencher os perfis.
3. Automatizar o backup do banco de produção.
4. Versionar a suíte de ponta a ponta (Playwright).
5. Importar um perfil a partir de um arquivo `farol-export/1`.
6. Iniciar a Fase 2: operações, primeiros conectores (Adzuna, Jooble, Remotive, Arbeitnow, Himalayas e quadros de ATS), normalização, deduplicação, fila e histórico.

## Atualização: hospedagem gratuita

Feita depois do fechamento da fase, em dezembro de 2026, para publicar o Farol na Vercel com banco Neon, sem custo.

**O que foi desenvolvido**
- Driver de armazenamento `database`: os arquivos ficam na tabela `StoredFile`, criptografados como no disco ([ADR 0008](adr/0008-arquivos-no-banco-na-hospedagem-gratuita.md)). Na Vercel, ele é o padrão.
- Limites ajustados à Vercel: 4 MB por arquivo e 100 MB por conta. O formulário confere o tamanho antes do envio.
- Build próprio para a Vercel (`npm run vercel-build`): confere as variáveis obrigatórias, aplica as migrações só em produção, pela conexão direta da Neon, e executa o build do Next.js.
- Código de convite (`INVITE_CODE`) no cadastro, com limite de tentativas erradas. Em produção, a primeira conta não pode mais ser criada sem o código, porque o endereço é público.
- Passo a passo em [10 — Implantação gratuita](10-implantacao-gratuita.md).

**Verificação**
- `npm run typecheck` e `npm run lint` sem erros.
- 106 testes aprovados: 69 unitários (9 arquivos) e 37 de integração (8 arquivos). Os novos cobrem o driver `database` (criptografia, adulteração, exclusão de documento, perfil e conta, rotação de chave), os limites, o código de convite e as variáveis de ambiente.
- Simulação da Vercel neste ambiente: build com `VERCEL=1` num banco descartável, HTTPS na frente, limite de 4,5 MB por requisição e uma pasta de armazenamento impossível de criar. Foram 27 de 27 verificações aprovadas, sem erros no navegador: cadastro com convite, conta administradora, cookie seguro, perfil, PDF com as fontes, DOCX, arquivo de 4,6 MB barrado antes do envio, documento de 3,9 MB guardado criptografado no banco e baixado sem alteração, segunda conta com o convite, acesso cruzado (404), exclusões e histórico.
- O deploy real na Vercel ainda não foi feito: depende das contas do dono do projeto.

