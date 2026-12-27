# 0034 — Os testes de tela rodam com um comando, sem internet

**Situação:** aceita · dezembro de 2026

## Contexto

Em cada fase, o Farol foi conferido num navegador de verdade: roteiros que clicam, digitam e olham as telas no tamanho de computador e no de celular. Esses roteiros ficavam fora do repositório. Quem mudasse uma tela depois não teria como saber se quebrou outra.

Os testes unitários e de integração não cobrem isso. Eles chamam os serviços do servidor, e não veem um botão que não responde, um texto que passa da largura do celular nem um formulário que perde o que a pessoa digitou.

Trazer os roteiros do jeito que estavam não serviria: dependiam da ordem, de dados deixados pelo roteiro anterior e de datas fixas, e alguns liam sites reais.

## Decisão

- **Um comando faz tudo:** `npm run test:e2e` compila se preciso, cria o banco, monta os dados, liga os serviços, abre o navegador e apaga o que criou.
- **Cada roteiro começa do mesmo ponto.** Ele recebe uma cópia do banco, um servidor e serviços só dele. Vários rodam ao mesmo tempo, em qualquer ordem, e dá para rodar um só.
- **O Farol testado é o compilado,** o mesmo que vai para produção, sem um modo especial para testes. As chaves, o segredo do agendador e os endereços dos serviços entram pelas variáveis de ambiente que ele já aceita.
- **Nada sai para a internet.** Os pedidos do servidor a outros sites são desviados para respostas gravadas. Um endereço sem resposta gravada faz o roteiro falhar, em vez de chegar ao site.
- **As datas acompanham o dia.** O mundo fictício é montado em relação a hoje: uma entrevista "amanhã" é sempre amanhã.
- **O navegador é parte do teste.** Um erro no console, uma resposta com erro ou uma tela mais larga que o aparelho reprova o passo, mesmo que o resto dê certo.
- **O Playwright fica fora das dependências,** como já era nos testes da extensão. Ele traz um navegador de centenas de megabytes, que a hospedagem não usa. Quem não tem recebe a instrução para instalar.
- **O comando é do próprio projeto,** e não o Playwright Test. Assim, vale qualquer versão do Playwright instalada no computador, e o que é próprio do Farol (cópias do banco, serviços por roteiro, extensão) fica num lugar só.

## Consequências

- Os testes provam que o Farol se comporta bem com serviços que respondem como o previsto. Não provam que o Google, o Telegram ou um provedor de IA respondem assim hoje: isso só se vê com contas reais.
- Quem muda um texto ou um botão pode precisar mudar o roteiro que o procura. É o preço de testar pelo que a pessoa vê.
- As respostas gravadas envelhecem. Quando uma fonte muda, o conector e a gravação mudam juntos, como já acontece nos testes de conectores.
- Os testes não rodam sozinhos a cada mudança no GitHub. Alguém precisa rodar o comando antes de publicar.
