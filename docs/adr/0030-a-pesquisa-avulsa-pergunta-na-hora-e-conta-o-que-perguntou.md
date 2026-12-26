# 0030 — A pesquisa avulsa pergunta às fontes na hora e conta o que perguntou

**Situação:** aceita · dezembro de 2026

## Contexto

O pedido original quer pesquisas pontuais, "sem necessariamente criar uma operação permanente". A operação serve para o que se repete; quem só quer olhar o que há de estágio em Belo Horizonte não precisa dela. Quatro pontos pediam uma decisão:

- **Cotas pequenas.** Três das fontes de consulta aceitam cerca de 100 perguntas por dia, e as operações automáticas dependem das mesmas cotas. Uma pesquisa com quatro palavras e três países já são doze perguntas a cada fonte.
- **Idioma.** Quase todas as fontes publicam em inglês. "Suporte técnico" não acha "technical support".
- **Parte não pode parecer o todo.** Uma lista sem aviso passa a ideia de que aquilo é tudo o que existe.
- **A lista de Oportunidades é da pessoa.** Uma curiosidade de um minuto não deve encher essa lista.

## Decisão

- **A frase vira filtros por regras, sem IA,** com a mesma leitura das buscas de eventos (`src/modules/phrase`). A pessoa vê os filtros e tira qualquer um. O que o Farol não entende vira palavra-chave ou aparece como "Ficou de fora da busca".
- **As palavras vão com os equivalentes em inglês,** tirados de um vocabulário fixo (`src/modules/search/vocabulary.ts`). Quando a busca pede um nível ou contrato, ele vai junto ("estágio marketing", "marketing intern"), porque cada fonte devolve só o começo de cada resultado.
- **A página abre com o que o Farol já tem** e consulta as fontes depois. Sozinha, ela faz as perguntas mais promissoras, tantas quantas uma operação faria numa rodada. As outras saem quando a pessoa clica em **Consultar mais**.
- **As pesquisas gastam no máximo 75% da cota do dia de cada fonte.** O resto fica para as operações.
- **Cada fonte diz o que foi perguntado a ela:** "Consultada com 2 dos 3 termos da busca", "Só tem vagas remotas", "Cadastre a chave gratuita". Uma fonte consultada em parte aparece com esse nome.
- **Com um tipo de vaga na busca, só entram as que dizem ser dele.** As que não informam a área, o contrato ou o nível ficam de fora, contadas, com um link para vê-las.
- **A vaga só entra no perfil quando a pessoa salva ou se candidata.** A elegibilidade é calculada na hora, com as mesmas regras das operações.
- **O texto não é guardado.** O banco recebe só uma impressão (SHA-256) de cada pergunta, por dois dias, para duas abas ou duas pessoas não repetirem a mesma consulta.
- **LinkedIn, Indeed, Gupy, EURES e Google entram como atalhos.** O Farol monta o endereço com a mesma busca, e o site só o recebe quando a pessoa clica.

## Consequências

- A pesquisa cabe no endereço da página: dá para voltar, guardar nos favoritos e transformar numa operação. As palavras ficam, por isso, no histórico do navegador e nos registros da hospedagem, que duram pouco. A política de privacidade diz isso.
- Uma pesquisa nova leva alguns segundos para mostrar tudo, e a lista se atualiza sozinha.
- As vagas trazidas por uma pesquisa são públicas e entram no acervo comum. Uma operação de outro perfil pode aproveitá-las, sem saber de onde vieram.
- O formato dos endereços dos atalhos vem de descrições de terceiros: não foi encontrada documentação dos próprios sites. Se um deles mudar, o atalho abre a página sem os filtros; nada mais é afetado.
- Uma operação guarda países, não regiões. Uma pesquisa por "Europa" vira a lista dos países dela ao ser salva como operação.
