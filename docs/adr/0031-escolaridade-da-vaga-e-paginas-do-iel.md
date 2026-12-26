# 0031 — A vaga diz a escolaridade que pede, e o IEL entra pelas páginas que ele libera

**Situação:** aceita · dezembro de 2026

## Contexto

O pedido original quer estágios e vagas de aprendiz para quem ainda estuda, conferidos com a escolaridade de cada perfil, e cita o CIEE, o Nube e o IEL entre as fontes a avaliar. Até aqui, as fontes conectadas quase não tinham esse tipo de vaga no Brasil, e o Farol só conferia se a pessoa estava matriculada em algum curso.

- **Dos três, só o IEL permite uma leitura sem contornar nada.** O portal IEL Carreiras não tem API nem termos de uso publicados. O `robots.txt` libera as páginas de vagas, fecha só `/api/` e aponta o mapa do site. A página de cada estado já traz todas as vagas dele, com cada informação num campo separado.
- **Quase todo estágio é para um nível de ensino.** Em dezembro de 2026, o portal tinha 1.879 vagas. Um estudante do ensino médio poderia se candidatar a uma em cada cinco; quem faz faculdade, a três em cada quatro. Sem comparar o nível, a lista mostraria como possíveis centenas de vagas que não são.

## Decisão

- **O Farol lê o mapa do site e a página de cada estado com vagas,** a cada 6 horas, duas por vez, uma leitura para toda a instalação. Nunca usa `/api/`. O `robots.txt` é conferido em toda leitura: se o site passar a pedir que robôs não leiam as páginas, a leitura para.
- **O estado que não respondeu não encerra vaga nenhuma;** o que saiu do mapa do site encerra as dele ([ADR 0023](0023-cada-leitura-declara-o-que-cobriu.md)).
- **A vaga guarda o nível mínimo e o máximo que pede,** cada um em andamento ou completo. A informação vem de um campo próprio da fonte ou do título de um estágio no Brasil ("Estágio de nível superior em Direito"). O texto corrido não é usado: uma escolaridade citada no meio dele pode ser só um diferencial.
- **No estágio, vale o curso de agora.** Ele faz parte de um curso (Lei 11.788/2008, art. 1º), e quem já se formou não pode ser contratado por ter o diploma. Nas outras vagas, vale o maior nível alcançado, e ter estudado mais não impede.
- **Um impedimento não esconde a vaga.** Ela continua na lista, marcada, com o que o anúncio pede e o que o perfil tem. O filtro de elegibilidade tira essas vagas da frente.
- **Sem informação, o Farol não supõe.** Perfil sem formação cadastrada fica "a confirmar". Vaga que não diz a escolaridade não recebe essa conferência.
- **Quem estuda já encontra o IEL marcado** numa operação nova, assim como quem procura estágio, aprendizagem ou programa de trainee. Para os outros, a fonte aparece desmarcada.

## Consequências

- O formato das páginas pode mudar sem aviso. Nesse caso, a leitura falha, a fonte aparece com o erro, e as vagas guardadas ficam como estavam.
- Vale o que o anunciante preencheu. Alguns anúncios marcam como estágio uma bolsa que pede curso completo, e o Farol mostra o impedimento que o próprio anúncio cria.
- O curso em si não é comparado: um estágio de Engenharia aparece sem impedimento para quem estuda Direito. A lista de cursos aceitos está na descrição da vaga e entra na análise de compatibilidade da IA.
- As vagas do IEL não entram nos números de mercado: quase só estágios de alguns estados, elas distorceriam os indicadores do Brasil.
