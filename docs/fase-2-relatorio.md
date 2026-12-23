# Relatório da Fase 2 — Operações e pesquisa

Dezembro de 2026.

## O que foi desenvolvido

**Operações de busca**
- Criar, editar, pausar, reativar, duplicar e excluir operações. Cada operação pertence a um perfil.
- Filtros: palavras-chave incluídas e excluídas, países e regiões, cidades, modalidade, tipo de contrato, nível, idioma do anúncio, salário mínimo e idade máxima da vaga.
- Empresas-alvo: basta colar o endereço do quadro de vagas da empresa na Greenhouse, na Lever ou na Ashby.
- **Buscar agora**: executa a operação na hora e mostra o resultado de cada fonte. Pode ser usado de novo depois de 1 minuto. As fontes de consulta (Himalayas, Adzuna e Jooble) só repetem a consulta depois de 15 minutos, para poupar as cotas.
- Histórico com as 30 execuções mais recentes. Cada uma mostra a situação de cada fonte (consultada, em dia, sem chave, limite atingido, tempo esgotado, erro ou não consultada) com o motivo, e fica como concluída, parcial ou com falha. Uma busca parcial nunca aparece como completa.

**Busca automática a cada 30 minutos, sem custo**
- O agendador roda pelo Vercel Schedules, no plano gratuito, numa rota protegida por `CRON_SECRET` ([ADR 0009](adr/0009-agendador-gratuito-a-cada-30-minutos.md)).
- Em cada rodada, ele lê os feeds que venceram o intervalo e executa as operações automáticas. Reservas no banco impedem que duas rodadas façam o mesmo trabalho. O que não couber no tempo fica para a rodada seguinte.
- Uma manutenção por hora encerra execuções travadas e apaga vagas antigas que nenhum perfil guardou.
- Alternativas documentadas: `npm run search:tick` (agendador do sistema), GitHub Actions e cron-job.org.
- A busca automática exige a autorização do perfil (consentimento `automated_search`). Revogar a autorização pausa na hora as buscas automáticas do perfil. Perfil de menor sem a autorização do responsável não tem busca automática.

**Fontes de vagas**
- Oito fontes conectadas: Remotive, Arbeitnow, Himalayas, Adzuna, Jooble e os quadros Greenhouse, Lever e Ashby ([06](06-fontes-e-integracoes.md#vagas-fontes-conectadas-fases-2-e-7)).
- Normalização: local, países, alcance do trabalho remoto, modalidade, contrato, nível, área, idioma, idiomas exigidos, restrições, salário, patrocínio de visto e datas. A descrição em HTML vira texto puro.
- Deduplicação entre fontes: a mesma vaga aparece uma vez, com todas as origens.
- Cotas diárias contadas no banco, intervalo mínimo por fonte e espera crescente depois de erros. As requisições se identificam só como `Farol/0.2 (busca de vagas)`, sem dados da pessoa.
- Em Configurações › Integrações, cada conta cadastra as próprias chaves (Adzuna, Jooble e, opcionalmente, Himalayas). Elas ficam criptografadas e nunca voltam para o navegador.

**Oportunidades**
- As vagas são guardadas uma vez para toda a instalação, e cada perfil tem os próprios resultados ([ADR 0011](adr/0011-vagas-globais-e-resultados-por-perfil.md)).
- Elegibilidade em cada vaga (sem impedimento, com condições, impedimento ou a confirmar), com o motivo e a base legal. Ela considera idade, cidadania, idiomas, país e restrições do anúncio.
- A avaliação é refeita sozinha quando o perfil, a vaga ou as regras mudam.
- Lista com abas (novas, salvas, descartadas e todas), busca por cargo ou empresa e filtros por elegibilidade, operação e fonte.
- Página da vaga com origem e link para o anúncio original.
- Ações: salvar, descartar e devolver às novas.
- Notificação de vagas novas nas execuções automáticas. No painel, o perfil ativo mostra as vagas ainda não vistas, as novas sem impedimento e as operações automáticas.

**Canais privados** (para sites sem API pública, como LinkedIn, Indeed e Gupy)
- **Alertas por e-mail:** um Google Apps Script gerado pelo Farol encaminha, a cada 15 minutos, os alertas de vagas que a pessoa já recebe no Gmail ([ADR 0010](adr/0010-alertas-por-email-com-apps-script.md)). O token do perfil aparece uma vez só, e o banco guarda apenas o hash dele. O Farol guarda só o link, o título e o resumo de cada vaga. O e-mail é descartado.
- **Registro por link:** a pessoa cola o link de uma vaga de qualquer site. O Farol lê a página pública com proteção contra SSRF. Sites que proíbem a leitura automatizada não são abertos: nesses casos, a pessoa informa o título.
- Essas vagas só existem para o perfil que as recebeu. A mesma vaga recebida por alerta e por link aparece uma vez.

**Privacidade**
- Os dois novos consentimentos (`automated_search` e `email_alerts`) aparecem em Configurações › Privacidade, onde podem ser revogados.
- A exportação de dados inclui operações, execuções, vagas e alertas, sem chaves nem tokens.
- A exclusão da conta apaga tudo isso.

**Documentação**
- Arquitetura, banco de dados, segurança e LGPD, fontes, operação e implantação gratuita atualizados.
- Três novas decisões de arquitetura (ADRs 0009 a 0011).

## O que está funcionando

Verificado nesta fase:

- `npm run typecheck` e `npm run lint` sem erros nem avisos.
- **283 testes unitários** (20 arquivos), aprovados. Os novos cobrem os conectores, com respostas reais gravadas e reduzidas, além da normalização, da classificação, da deduplicação, da elegibilidade por vaga, da leitura dos alertas por e-mail, da limpeza de links e da proteção contra SSRF.
- **89 testes de integração** (11 arquivos), aprovados, com PostgreSQL de verdade e sem acessar a internet. Os novos cobrem:
  - consentimentos;
  - execuções completas, parciais, por tempo esgotado e com fonte fora do ar;
  - cotas e intervalos;
  - duas rodadas simultâneas do agendador;
  - deduplicação;
  - isolamento entre perfis e contas;
  - alertas e links;
  - reavaliação da elegibilidade;
  - exportação e exclusão.
- `npm run build` aprovado (50 rotas).
- **Teste de ponta a ponta no build de produção**, num banco descartável: 61 verificações em cinco rodadas.
  - **Primeira rodada:** usou as APIs reais da Remotive, da Arbeitnow e da Himalayas. **Buscar agora** terminou em 3 segundos.
  - **Rodadas seguintes:** sem consultar as fontes.
  - **O que foi verificado:**
    - o agendador recusa chamadas sem o segredo e não devolve dados pessoais;
    - busca automática recusada sem autorização;
    - intervalo de 1 minuto;
    - elegibilidade em cada vaga;
    - token dos alertas mostrado uma vez só;
    - alerta de exemplo importado;
    - token errado ou revogado recusado;
    - registro de link do LinkedIn sem abrir a página;
    - link repetido não duplicado;
    - exportação sem segredos;
    - outra conta sem acesso (404);
    - revogação que pausa as buscas;
    - celular sem rolagem lateral;
    - nenhum erro no navegador.
  - Só uma verificação falhou na primeira passada, por um erro de tempo no próprio script de teste. Corrigido o script, ela passou.

Correções feitas durante a verificação:

- Registro por link: a regra que bloqueia endereços IPv6 com um IPv4 embutido bloqueava também todos os endereços IPv4, e nenhuma página podia ser lida.
- Descrições em HTML de dados estruturados seriam gravadas com as marcações.
- Uma fonte nova nunca era lida na primeira busca: o primeiro **Buscar agora** sempre falhava.
- Duas execuções ao mesmo tempo: uma registrava erro numa fonte que a outra ainda estava lendo pela primeira vez.
- Vagas gravadas durante uma avaliação podiam ficar de fora da avaliação seguinte.
- Vagas remotas sem países informados apareciam como "qualquer país". Agora aparecem como "países não informados".
- "We do not provide visa assistance" era lido como oferta de patrocínio de visto.
- A elegibilidade guardada só era refeita quando o perfil mudava, e não quando a vaga ou as regras mudavam.
- As contagens, o filtro por elegibilidade e o painel usavam avaliações antigas. Só a página exibida era reavaliada.
- A mesma vaga recebida por alerta e por link aparecia duas vezes.
- **Tempo esgotado:**
  - uma fonte que ficava sem consulta por falta de tempo aparecia como "não consultada";
  - a execução ainda podia sair como concluída;
  - o painel de fontes da operação podia mostrar a situação de uma execução anterior.
- No celular, as ações dos painéis espremiam a descrição.
- O menu lateral ainda marcava Oportunidades e Operações como "Disponível na fase 2".

## Como testar

1. Siga a [primeira instalação](09-operacao.md#primeira-instalação) e entre com a sua conta.
2. Em **Operações → Nova operação**, escolha o perfil, as palavras-chave, os países e as fontes. Para receber vagas sozinho, marque a busca automática e autorize.
3. Abra a operação e clique em **Buscar agora**. Confira o resultado de cada fonte e o histórico.
4. Em **Oportunidades**, filtre por elegibilidade, abra uma vaga e confira o motivo e a base legal. Salve ou descarte.
5. Em **Oportunidades → Registrar por link**, cole o link de uma vaga.
6. Para as buscas automáticas no computador, deixe o Farol rodando e chame o agendador (ver [09](09-operacao.md#buscas-automáticas)):

   ```bash
   npm run search:tick
   ```

7. Em **Configurações → Integrações**, confira o painel **Busca automática** e cadastre as chaves das fontes, se quiser.
8. Os alertas por e-mail precisam do Farol publicado na internet: siga o [passo 8 da implantação gratuita](10-implantacao-gratuita.md#8-alertas-por-e-mail-opcional).
9. Rode os testes:

   ```bash
   npm test
   ```

   ```bash
   npm run test:integration
   ```

   Os testes de integração precisam de um banco com "test" no nome (ver [09](09-operacao.md#testes-e-verificações)). Nenhum teste consulta as fontes de verdade.

## Quais integrações estão conectadas

**Fontes de vagas que funcionam sem chave:**
- Remotive: no máximo 4 leituras por dia, e as vagas chegam com 24 horas de atraso.
- Arbeitnow.
- Himalayas: até 200 consultas por dia para a instalação.
- Quadros de vagas da Greenhouse, da Lever e da Ashby.

**Fontes que precisam de chave gratuita:**
- Adzuna e Jooble. Enquanto a chave não é cadastrada, elas aparecem como "Sem chave" e as execuções que as usam ficam como parciais.

**Canais privados:**
- Alertas por e-mail do Gmail, por meio do Google Apps Script da própria pessoa.
- Registro de vagas por link.

**Agendador:**
- Vercel Schedules, assim que o `CRON_SECRET` for configurado na Vercel.

**Ainda não conectados:** provedores de IA, eventos, calendário e notificações externas, como e-mail e push. As páginas correspondentes informam que estão indisponíveis.

## Quais limitações permanecem

**Agendador**
- **O Vercel Schedules está em fase beta.** No plano gratuito, cada rodada pode atrasar até 15 minutos. Sem o **Buscar agora**, uma vaga nova leva até cerca de 45 minutos para aparecer.
- O plano permite 5.000 execuções por ciclo de cobrança, e a rodada a cada 30 minutos gasta cerca de 1.500.
- O GitHub Actions pode atrasar ou pular execuções.
- O cron-job.org espera só 30 segundos pela resposta, e uma rodada longa é retomada na seguinte.
- **O uso do banco gratuito é uma estimativa:** cerca de 36 das 100 CU-hora mensais da Neon. Ainda não foi medido em produção.

**Fontes e vagas**
- **Remotive:** amostra com 24 horas de atraso e só 4 leituras por dia.
- **Adzuna e Jooble:** só funcionam depois que a pessoa pedir e cadastrar a chave.
- **LinkedIn, Indeed, Glassdoor e Gupy** não têm API pública. Só entram pelos alertas por e-mail ou pelo registro por link.
- **Classificação das vagas guardadas:** uma vaga só é classificada de novo (por exemplo, o patrocínio de visto) quando a fonte a envia outra vez. A elegibilidade, por outro lado, é refeita a cada mudança.
- A unificação de vagas por link depende de reconhecer o site. Links de sites desconhecidos com endereços diferentes podem gerar duas entradas.

**Operações**
- **Ainda faltam:**
  - excluir países e regiões;
  - filtrar por área (a área já é detectada e gravada);
  - fazer uma pesquisa avulsa sem criar uma operação.

**Alertas por e-mail**
- Só para Gmail. Outlook e outros provedores ainda não são suportados.
- Exigem o Farol publicado na internet.
- **O Apps Script não foi executado numa conta Google real.** O script gerado foi conferido, e a rota que ele chama foi testada com um alerta de exemplo.

**Projeto**
- **Implantação pendente do lado do dono:** o `CRON_SECRET` na Vercel e o deploy real ainda não foram feitos.
- **O teste de ponta a ponta continua fora do repositório.** Ele vai virar uma suíte Playwright.
- **Sem backup automático na hospedagem gratuita.**

## Quais são os próximos passos

1. Publicar a versão nova na Vercel e configurar o `CRON_SECRET` só no ambiente Production. Depois, fazer **Redeploy** e conferir a primeira rodada em Configurações › Integrações ([passo 7](10-implantacao-gratuita.md#7-buscas-automáticas)).
2. Criar as operações de cada perfil e, se quiser mais cobertura, pedir as chaves gratuitas da Adzuna e do Jooble.
3. Instalar o script dos alertas por e-mail a partir do Farol publicado.
4. Acompanhar o consumo da Neon e da Vercel no primeiro mês.
5. Completar as operações: excluir países, filtrar por área e fazer pesquisas avulsas.
6. Versionar a suíte de ponta a ponta.
7. Iniciar a Fase 3: provedores de IA com chaves da própria pessoa, análise de cada vaga em relação ao perfil e sugestões para o currículo, sem inventar experiências, certificados ou competências.
