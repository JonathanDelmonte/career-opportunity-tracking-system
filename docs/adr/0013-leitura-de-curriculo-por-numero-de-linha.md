# 0013 — Na importação, a IA aponta as linhas do currículo e o código copia

**Situação:** aceita · dezembro de 2026

## Contexto

A leitura por regras depende dos títulos de seção e de formatos conhecidos. Ela vai bem em currículos organizados e mal nos que fogem do padrão: sem títulos, com vários cursos na mesma linha ou com o cargo no meio de uma frase. A mesma conta importa vários currículos, de pessoas e modelos diferentes. Uma IA entende esses casos, mas pode reescrever textos, completar o que não está escrito e receber dados pessoais que não precisa ver.

## Decisão

- **Linhas numeradas:** o texto vai para a IA com as linhas numeradas. Para resumo, descrição e destaques, ela responde o número das linhas, e o código copia o texto do arquivo (`src/modules/resumes/import/ai/reading.ts`).
- **Campos curtos conferidos:** cargo, empresa, tecnologias, cursos e datas vêm da IA, mas só valem se estiverem escritos no arquivo. Um mês que o arquivo não informa é descartado, e fica só o ano, com aviso.
- **Nada some:** marcadores esquecidos dentro de um item entram nele. Linhas que a IA não usou aparecem na revisão como não separadas.
- **Sem identificação:** os dados pessoais são lidos dentro do Farol e trocados por marcadores antes do envio (`mask.ts`). O código desfaz a troca nos nomes que contêm uma cidade, como o de uma escola.
- **A leitura por regras continua:** ela roda sempre, fornece os dados pessoais e assume quando a IA está desligada, sem autorização ou fora do ar.
- **Sem fila:** a leitura roda na própria ação, porque a pessoa está esperando para revisar. O limite é de 170 segundos.

## Consequências

- Um destaque importado é sempre igual ao do arquivo. A IA pode errar ao separar, por exemplo pondo um item na seção errada, e por isso a revisão antes de aplicar continua obrigatória.
- A resposta fica curta, já que os textos longos não voltam. Um currículo de uma página cabe no limite gratuito do Groq.
- A troca dos dados pessoais é feita por regras e não garante 100%. A pessoa pode desligar a IA a cada importação.
- PDFs escaneados como imagem continuam sem leitura, porque o Farol extrai o texto antes de chamar a IA.
