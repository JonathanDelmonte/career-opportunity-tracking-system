# 0026 — O Farol reconhece respostas por e-mail, sem receber acesso ao Gmail e sem mudar nada sozinho

**Situação:** aceita · dezembro de 2026

## Contexto

Depois de enviada, uma candidatura só avança por e-mail: confirmação, teste, convite, proposta ou negativa. Até aqui, a pessoa lia a resposta e mudava a etapa à mão.

Reconhecer essas mensagens exige ler e-mails, o dado mais sensível que o Farol já tratou. O pedido do projeto é claro: só com autorização expressa, e sem tratar mensagem de terceiros como resposta confirmada.

Os dois serviços oferecem caminhos diferentes:

- **Gmail:** as permissões de leitura são [restritas](https://developers.google.com/workspace/gmail/api/auth/scopes). Um aplicativo público que as use passa por uma avaliação de segurança. Mesmo um aplicativo só da pessoa deixaria no servidor do Farol um token com acesso à caixa inteira.
- **Outlook:** a permissão [`Mail.Read`](https://learn.microsoft.com/en-us/graph/permissions-reference) funciona com contas pessoais e não pede aprovação de um administrador, mas também alcança a caixa inteira. A menor, `Mail.ReadBasic`, não dá acesso ao texto.

## Decisão

- **No Gmail, quem lê é um script na conta da pessoa,** como nos alertas de vagas ([ADR 0010](0010-alertas-por-email-com-apps-script.md)). Ele pergunta ao Farol o que procurar e envia só as mensagens que combinam. O manifesto do projeto limita a permissão a `gmail.readonly`. O serviço comum do Apps Script, o [`GmailApp`](https://developers.google.com/apps-script/reference/gmail/gmail-app), só funciona com acesso total, então o script usa o [serviço avançado](https://developers.google.com/apps-script/advanced/gmail).
- **No Outlook, o Farol usa OAuth com `Mail.Read`** e o aplicativo de login da pessoa ([ADR 0025](0025-gravar-num-calendario-proprio-com-o-login-da-pessoa.md)). A tela e a autorização dizem que a permissão alcança a caixa inteira. O código pede primeiro só remetente, assunto e data, e abre o texto apenas do que parece ter relação com uma candidatura.
- **Sem ligar nada, dá para colar um e-mail** na página da candidatura.
- **O reconhecimento é por regras, sem IA.** Cada indício vale pontos: domínio da empresa, conversa que a pessoa começou, link ou nome da vaga, sistema de recrutamento. É preciso algum indício de quem enviou: só o conteúdo não basta. Se duas candidaturas combinam, a escolha é da pessoa.
- **O resultado é sempre uma sugestão.** A pessoa vê a mensagem, o motivo da ligação e a etapa sugerida, e confirma, corrige ou descarta. Sem isso, nada muda na candidatura.
- **O que não é reconhecido não é guardado.** O que é reconhecido fica criptografado, em trecho. Descartar apaga o conteúdo na hora; sem conferência, ele sai em 90 dias.
- **Mensagem suspeita vem com alerta:** no spam, sem remetente confirmado ou de um endereço comum em nome de uma empresa.

## Consequências

- O Farol nunca tem acesso ao Gmail. O token do script só permite enviar mensagens a um perfil e ler o que o Farol procura, o que inclui os nomes das empresas e das vagas. A tela avisa para não compartilhar o script.
- Instalar o script leva alguns minutos e um passo a mais que o dos alertas: o manifesto.
- A autorização do Outlook fica no banco, criptografada. Quem a obtivesse, junto com a chave mestra, leria a caixa inteira. Por isso ela é opcional, dita com clareza, e desligar a apaga.
- Uma empresa que escreve de um endereço sem relação com o próprio nome pode não ser reconhecida. A pessoa cola a mensagem ou muda a etapa à mão.
- As regras cobrem português, inglês, espanhol, italiano, francês e alemão. Em outros idiomas, a mensagem pode ser ligada à vaga sem que o Farol entenda o que ela diz.
- Os testes usam caixas de mentira, que seguem a documentação dos serviços. Falta testar com uma conta real de cada um.
