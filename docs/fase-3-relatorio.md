# Relatório da Fase 3 — Inteligência artificial

Dezembro de 2026.

## O que foi desenvolvido

**Provedores e chaves** (Configurações › Provedores de IA)
- Quatro provedores, com a chave de cada conta ([ADR 0007](adr/0007-ia-multiprovedor-com-chaves-do-usuario.md)):
  - **Groq:** plano gratuito sem cartão. É o jeito de começar sem gastar nada.
  - **OpenRouter:** modelos gratuitos (`:free`) e pagos. O Farol só aceita provedores que não guardam nem usam o conteúdo para treino (`data_collection: deny`).
  - **Anthropic:** Claude Opus 5.5 por padrão. Sonnet 5.5 e Haiku 5.5 são opções mais baratas, com a estimativa de custo de cada uma.
  - **OpenAI:** GPT-6.2 Sol por padrão, além de opções mais baratas e mais caras.
- A chave é conferida com o provedor antes de ser salva. Ela fica criptografada com contexto próprio e nunca volta para o navegador (a tela mostra só os 4 últimos caracteres). A exportação de dados não a inclui, e a rotação da chave mestra a recriptografa.
- No Groq, a pessoa informa o plano da conta. Chamadas no plano gratuito custam zero e não contam no limite de gasto.
- No OpenRouter, a lista pública de modelos aparece com o preço de cada um e um filtro "só gratuitos". Só entram modelos que devolvem resposta estruturada.
- **Alternativa automática em recusas (Anthropic):** com Opus 5.5 e Sonnet 5.5, se o filtro de segurança da Anthropic recusar um pedido, a própria Anthropic refaz o pedido com outro modelo (`fallbacks: "default"`). As duas tentativas são cobradas, e o limite de gasto reserva esse pior caso. O Haiku 5.5 não tem essa alternativa.

**Rotas, fila e limite de gasto**
- Cada tipo de tarefa tem uma rota com até três opções: análise, currículo e carta, termos de busca e banco de respostas. Em "Automático", a rota usa os provedores com chave, na ordem do cadastro.
- **Alternativa entre provedores:** se um provedor falhar (limite por minuto, fora do ar, chave inválida, sem crédito ou pedido grande demais para o plano gratuito), o Farol tenta a próxima opção da rota.
- **Fila:** se todas as opções falharem por um motivo passageiro, a tarefa volta para a fila com espera crescente. Ela é tentada de novo até 5 vezes, inclusive nas rodadas do agendador. A tela mostra a situação e permite tentar de novo ou cancelar.
- As tarefas rodam logo depois do pedido, em segundo plano, e a página se atualiza sozinha.
- **Limite de gasto por mês:** US$ 5 por padrão, até US$ 500. Com 0, só os planos gratuitos são usados. Antes de cada chamada paga, o pior caso é reservado numa transação com trava por conta, e duas tarefas ao mesmo tempo nunca passam juntas do limite. Ao atingir o limite, as tarefas pagas param até o mês seguinte, com um aviso.
- **Consumo de IA:** cada chamada registra provedor, modelo, tokens de entrada e de saída, custo, duração e situação. A página de consumo mostra o mês por modelo, por tarefa e chamada a chamada.
- Proteções de uso: no máximo 60 pedidos manuais por hora por conta. A análise automática das vagas novas vem desligada. Quando ligada, analisa por dia até o número escolhido (10 por padrão, de 1 a 50), só vagas dos últimos 7 dias sem impedimento de elegibilidade e só em perfis que autorizaram a IA.

**Autorização e privacidade**
- **Consentimento por perfil** (`ai_processing`): a pessoa vê o que é enviado e o que nunca é. Sem ele, nada sai do Farol. Revogar para os envios na hora e cancela a fila do perfil.
- Perfil de menor só usa IA depois que a autorização do responsável estiver registrada.
- **O que é enviado:** só dados profissionais (título, resumo, competências com a situação de cada uma, experiências, projetos, formação, certificações, idiomas e instruções permanentes), além de dois dados: se o perfil é de menor de idade e o país de residência.
- **O que nunca é enviado:** nome, e-mail, telefone, endereço, documentos, data de nascimento, cidade e estado, nacionalidades, dados do responsável e links pessoais. Antes do envio, os textos livres passam por uma limpeza que troca e-mails, telefones, links e números de documento por marcadores.
- O texto do anúncio e as perguntas de formulário vão marcados como conteúdo de terceiros, que a IA deve tratar como dado e nunca como instrução.
- **Perguntas sensíveis** nunca são enviadas à IA nem respondidas sozinhas. Isso vale para raça, cor ou etnia, gênero e orientação sexual, deficiência, saúde e gravidez, religião, opinião política e filiação sindical, estado civil e filhos, antecedentes criminais e dados biométricos ou genéticos.
- **Transferência internacional:** a autorização de cada perfil informa, em destaque, que os provedores de IA ficam fora do Brasil (LGPD, art. 33, VIII).
- **Política de privacidade atualizada** (versão `2026-12-21`). Ela passa a descrever:
  - as buscas de vagas, os alertas por e-mail e o registro por link;
  - o uso de IA e a transferência internacional;
  - por quanto tempo ficam as tarefas (90 dias) e os registros de uso da IA (400 dias).

  Quem já tinha aceitado a versão anterior aceita de novo no próximo acesso, vendo a lista do que mudou.

**Análise de compatibilidade explicável** (na página de cada vaga)
- A IA lê o anúncio: resumo, cargo, nível, tempo de experiência, formação, idiomas e até 15 requisitos. Para cada requisito, ela aponta os itens do perfil que servem de evidência, por códigos curtos (`S2`, `E1`, `P3`).
- **A nota é calculada pelo Farol, não pela IA** ([ADR 0012](adr/0012-ia-le-e-o-codigo-decide.md)). O código:
  - descarta evidências inexistentes ou que não citam a tecnologia pedida;
  - completa evidências que a IA esqueceu;
  - nunca conta como domínio uma competência "em desenvolvimento";
  - deixa "em parte" um requisito com uma tecnologia ausente do perfil;
  - calcula idiomas, formação e tempo de experiência pelos dados do perfil (cidadania não conta como domínio do idioma).
- **Critérios ponderados:** obrigatórios (35), desejáveis (15), experiência e nível (15), idiomas (15), formação (10) e preferências de modalidade, contrato, salário e local (10). Um critério sem dados no anúncio sai da conta, e os demais são redistribuídos.
- **O que a tela mostra:** a porcentagem, a classificação, os pontos de cada critério, os motivos a favor e contra e cada requisito com as evidências e os ajustes feitos pelo código. Uma vaga com impedimento de elegibilidade nunca é recomendada.
- A análise fica marcada como desatualizada quando o perfil ou a vaga mudam.
- A lista de oportunidades mostra a nota da IA e pode ser ordenada por ela.

**Currículo personalizado para a vaga**
- Vira um currículo novo, ligado à vaga. O currículo principal nunca é alterado.
- **O que a IA pode fazer:**
  - reordenar competências, projetos e certificações;
  - esconder projetos e certificações sem relação com a vaga (nunca experiências nem formação);
  - reescrever o título, o resumo, as descrições e os destaques;
  - traduzir para o idioma da vaga.
- **Verificador de fidelidade:** confere frase por frase e retira o que não tem base no perfil. Isso inclui:
  - tecnologia ausente;
  - número que não aparece no perfil;
  - domínio de competência em desenvolvimento;
  - nível de cargo acima do real;
  - idioma ou nível de idioma não informado.

  O relatório mostra o que saiu e por quê.
- **Comparação:** uma página mostra o original e a versão da vaga lado a lado, com as diferenças marcadas.

**Carta de apresentação**
- É gerada no idioma escolhido e segue as instruções permanentes do perfil para cartas. Também passa pelo verificador.
- A assinatura com o nome é posta pelo código, porque o nome nunca vai para a IA.
- A carta pode ser editada e copiada. Todas ficam em **Cartas de apresentação**.

**Banco de respostas**
- A IA rascunha respostas para perguntas de formulário de candidatura, no idioma pedido, só com fatos do perfil. Quando falta informação, a resposta fica marcada como "precisa de informação sua".
- Também dá para escrever respostas à mão, até 200 por perfil, e copiar cada uma.

**Termos alternativos de busca**
- No editor da operação, a IA sugere outros nomes do mesmo cargo em outros idiomas e países (por exemplo, *Junior Frontend Developer*, *Graduate Software Engineer*, *Trainee*, *Werkstudent*) e palavras para excluir.
- Só entra na operação o que a pessoa marcar.

**Painel, atividades e dados da conta**
- O painel mostra as vagas analisadas pela IA e o gasto do mês. O histórico de atividades diz qual tarefa de IA foi pedida.
- A exportação de dados inclui análises, cartas, respostas, preferências, tarefas e chamadas de IA. As chaves ficam de fora.
- A exclusão da conta apaga tudo isso.

**Documentação**
- Arquitetura, banco de dados, segurança e LGPD, fontes e integrações, custos, roteiro e operação atualizados.
- ADR 0007 aceita, e uma decisão nova, a [ADR 0012](adr/0012-ia-le-e-o-codigo-decide.md).

## O que está funcionando

Verificado nesta fase:

- `npm run typecheck` e `npm run lint` sem erros nem avisos.
- **370 testes unitários** (27 arquivos), aprovados. Os novos cobrem:
  - o dicionário de termos;
  - o verificador de fidelidade;
  - o cálculo da nota;
  - o esquema das respostas;
  - a limpeza de dados pessoais;
  - as perguntas sensíveis;
  - o catálogo e os custos;
  - a comparação de currículos;
  - os adaptadores dos provedores, com respostas simuladas: o formato do pedido, a tabela de erros, as recusas, a espera pedida pelo provedor e a alternativa automática da Anthropic, ligada no Opus 5.5 e desligada no Haiku 5.5.
- **111 testes de integração** (12 arquivos), aprovados, com PostgreSQL de verdade e provedores simulados. Nenhum teste chama uma IA de verdade. Os novos cobrem:
  - nada é enviado sem consentimento ou sem chave, e perfil de menor exige o responsável;
  - revogar cancela a fila;
  - a chave nunca é exposta nem exportada;
  - o pedido não leva nome, e-mail, telefone, endereço, cidade, nacionalidades, links nem data de nascimento;
  - evidências inventadas são descartadas;
  - a alternativa entre provedores e a volta para a fila;
  - a desistência depois de 5 tentativas;
  - o custo registrado e o limite mensal respeitado;
  - um pedido grande demais nunca vai ao plano gratuito do Groq;
  - as análises automáticas;
  - currículo, carta e respostas, com as frases inventadas retiradas e o currículo principal intacto;
  - os termos de busca;
  - a rotação de chaves.
- `npm run build` aprovado (55 rotas).
- **Teste de ponta a ponta no build de produção,** num banco descartável, com um provedor simulado no próprio computador (nenhuma IA real foi chamada):
  - **Primeira passada:** 36 verificações. As 3 que falharam eram erros do próprio script de teste.
  - **Segunda passada,** depois das correções: 13 verificações. A única falha era um seletor do script. A tela foi conferida na captura.
  - **Terceira passada,** depois da nova versão da política: 16 verificações, todas aprovadas. Ela conferiu:
    - o novo aceite no login, com a lista do que mudou;
    - a recusa sem marcar a caixa;
    - a política pública com a IA, a transferência internacional e os prazos de guarda;
    - o link de preços do Groq;
    - nenhum erro no navegador.
  - **O que foi verificado:**
    - a vaga sem chave aponta para a configuração;
    - uma chave fora do formato é recusada;
    - só os 4 últimos caracteres aparecem;
    - a autorização é pedida na própria vaga;
    - a análise mostra a nota, os critérios e as evidências;
    - a nota da IA desmentida pelo código não aparece;
    - currículo e carta sem as frases inventadas, e uma assinatura só;
    - pergunta sensível recusada sem chamar a IA;
    - os termos adicionados à operação;
    - a análise de uma vaga em inglês considera o nível do perfil;
    - a lista ordenada pela nota;
    - o consumo por modelo e por tarefa;
    - nenhum dado pessoal nos pedidos;
    - identificação genérica (`Farol/0.2 (busca de vagas)`);
    - nenhum erro no navegador.

Correções feitas durante a verificação:

- Um requisito marcado como atendido pela IA continuava atendido mesmo quando uma das tecnologias pedidas não existia no perfil, ou existia só "em desenvolvimento".
- Pedidos de idioma no feminino ("língua inglesa", "língua espanhola") não eram reconhecidos.
- A nota da IA aparecia mesmo quando o código mudava a avaliação, e as duas se contradiziam.
- Quando a IA escrevia "[nome]" na despedida, a carta saía com duas assinaturas.
- Um requisito "em estudo" com duas tecnologias não dizia qual delas faltava no perfil.
- O critério de requisitos obrigatórios não explicava que formação e idiomas contam nos critérios próprios.
- A comparação contava duas vezes um resumo que o original não tinha ("4 diferenças" com 3 marcas) e o chamava de "reescrito".
- A página de consumo escrevia "Dezembro De 2026".
- O histórico de atividades repetia a entidade ("Tarefa de IA pedida · tarefa de IA").
- A política de privacidade ainda dizia que nenhum dado ia para serviços externos e tratava buscas e IA como fases futuras. Ela ganhou a versão `2026-12-21`, e a autorização de IA de cada perfil passou a informar a transferência internacional.
- O link de preços do Groq levava à página inicial do site. Agora aponta para a página de modelos e preços.
- A página pública da política gerava um erro 404 no navegador ao pré-carregar o endereço inicial, um problema que vinha da Fase 1.

## Como testar

1. Entre no Farol. Como a política de privacidade mudou de versão, aceite a nova versão (a tela lista o que mudou).
2. Crie uma chave gratuita do Groq em [console.groq.com/keys](https://console.groq.com/keys) (não precisa de cartão).
3. No Farol, abra **Configurações → Provedores de IA**, cole a chave no cartão do Groq, escolha **Gratuito** e clique em **Salvar e conferir a chave**.
4. Abra uma vaga em **Oportunidades**. Na primeira vez, autorize o uso de IA no próprio painel da vaga (ou em **Configurações → Privacidade**). Clique em **Analisar com IA** e confira a nota, os critérios e as evidências.
5. Na mesma vaga, gere o **currículo para a vaga** e clique em **Comparar**. Depois, gere a **carta de apresentação** e abra a carta para editar.
6. Em **Banco de respostas**, cole uma pergunta de formulário e clique em **Rascunhar resposta**.
7. Em **Operações**, edite uma operação e clique em **Sugerir termos com IA**.
8. Em **Configurações → Provedores de IA → Ver chamadas**, confira os tokens e o custo de cada chamada.
9. Rode os testes:

   ```bash
   npm test
   ```

   ```bash
   npm run test:integration
   ```

   Nenhum teste chama uma IA de verdade.

## Quais integrações estão conectadas

**Provedores de IA** (cada conta usa a própria chave):
- **Groq:** plano gratuito ou pago.
- **OpenRouter:** modelos gratuitos e pagos, só com provedores que não guardam os dados. Os modelos Gemini, do Google, podem ser usados por aqui.
- **Anthropic:** Claude Opus 5.5 por padrão, ou Sonnet 5.5 e Haiku 5.5, com a alternativa automática em recusas no Opus e no Sonnet.
- **OpenAI.**

Até agora, os quatro foram testados só com respostas simuladas, no formato documentado de cada API. **Nenhuma chamada real foi feita neste ambiente,** porque ele não tem chaves. A primeira chamada real acontece quando a chave for cadastrada.

**Continuam como na Fase 2:** as fontes de vagas, os alertas por e-mail, o registro por link e o agendador, que agora também processa a fila de IA.

**Ainda não conectados:** candidaturas, eventos, calendário e notificações externas, como e-mail e push.

## Quais limitações permanecem

**Provedores**
- **As chamadas reais ainda não foram feitas.** Os formatos seguem a documentação oficial, mas o primeiro uso pode exigir ajustes.
- **Groq gratuito:** no GPT-OSS 120B, o limite é de 8 mil tokens por minuto e cerca de 100 pedidos por dia.
  - Análises, termos e respostas cabem.
  - Currículos e cartas de perfis longos podem passar do limite e seguem para a próxima opção da rota.
  - Sem outra opção, a tarefa falha com o motivo.
  - Com muitas análises automáticas, os pedidos do dia podem acabar.
- **OpenRouter gratuito:** 50 pedidos por dia, ou 1.000 depois de comprar US$ 10 em créditos. Os modelos gratuitos mudam com frequência. A exigência de não guardar os dados deixa menos modelos disponíveis.
- **Gemini direto não é suportado,** porque o plano gratuito do Google pode usar o conteúdo enviado para melhorar os produtos, com revisão humana. Os modelos Gemini continuam acessíveis pelo OpenRouter.
- **Modelos locais (Ollama) não são suportados.** Eles exigem um computador ligado com o modelo instalado e não rodam na hospedagem gratuita.
- Assinaturas de chat (ChatGPT, Claude, Gemini) não dão créditos de API.

**Qualidade**
- **O verificador é por regras.** Ele retira frases com tecnologias, números, níveis de cargo e idiomas sem base no perfil, mas pode retirar uma frase verdadeira escrita de outro jeito. Também pode deixar passar uma afirmação inventada que não cite nada disso (por exemplo, "atendi clientes internacionais"). Por isso, todo texto gerado deve ser revisado antes do envio.
- A conferência de idioma vale para a frase inteira: uma frase que cita um idioma com nível acima do perfil sai por completo.
- **A nota depende da leitura que a IA faz do anúncio.** Os pesos são fixos e ainda não podem ser ajustados.
- As análises automáticas rodam só nas rodadas do agendador e respeitam o limite diário.

**Projeto**
- **O teste de ponta a ponta continua fora do repositório.**
- **Implantação pendente do lado do dono:** a versão nova ainda não foi publicada na Vercel.

## Quais são os próximos passos

1. Publicar a versão nova na Vercel. As migrações rodam no deploy de produção.
2. Criar a chave gratuita do Groq, cadastrar no Farol, autorizar a IA em cada perfil e analisar algumas vagas.
3. Opcional:
   - uma chave do OpenRouter, como segunda opção gratuita;
   - uma chave da Anthropic com créditos, para currículos e cartas com a melhor escrita (Opus 5.5 por padrão; Sonnet 5.5 e Haiku 5.5 custam menos).
4. Ajustar o limite do mês e as rotas e, se quiser, ligar a análise automática das vagas novas.
5. Iniciar a Fase 4, de candidaturas: o modo manual assistido (o Farol prepara currículo, carta e respostas e abre o formulário oficial) e o acompanhamento por etapas.
6. Depois:
   - versionar a suíte de ponta a ponta;
   - permitir ajustar os pesos da nota;
   - avaliar modelos locais (Ollama) para quem roda o Farol no próprio computador.
