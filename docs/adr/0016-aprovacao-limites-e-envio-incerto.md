# 0016 — Nada sai sem aprovação, todo envio cabe nos limites e um envio incerto nunca se repete sozinho

**Situação:** aceita · dezembro de 2026

## Contexto

Uma candidatura não tem como ser desfeita. Um envio repetido, com o documento errado ou em massa prejudica a pessoa diante da empresa e pode bloquear a conta dela no site. O pedido quer automação, mas também limites, registro de cada candidatura e aprovação quando ela for necessária.

## Decisão

**Aprovação**
- Uma candidatura só entra na fila depois de aprovada, uma a uma ou numa lista em que cada item pode ser desmarcado. Falta de currículo ou de resposta obrigatória impede a aprovação, com o motivo na tela.
- **Os documentos são congelados na aprovação.** O PDF do currículo e o da carta ficam guardados como estavam, e é essa cópia que sai. Trocar o currículo ou a carta tira a candidatura da fila.
- O **modo automático** escolhe vagas já analisadas pelos critérios da pessoa, cria a candidatura, pede à IA o currículo e a carta e para em "Aguardando aprovação". A única exceção, opcional e desligada por padrão, é a vaga que pede currículo por e-mail. Ela nunca vale em perfil de menor de idade.
- **A exceção é conferida de novo na hora de sair.** O e-mail pode esperar horas na fila por causa dos limites. Se nesse tempo a pessoa desligar a regra, revogar a autorização do modo automático, bloquear a empresa ou mudar os critérios, ele não sai, e a candidatura volta a esperar a aprovação dela. O que a própria pessoa aprovou continua na fila.

**Limites**
- Por perfil: por dia, por semana, por fonte, por operação de busca, intervalo mínimo, dias e horários. Os padrões são 10 por dia, 40 por semana, 5 por fonte, 5 por operação, 2 minutos de intervalo, das 8h às 20h.
- A reserva de cada envio usa uma trava por perfil no banco. Dois envios ao mesmo tempo não passam juntos pelo mesmo limite.
- Depois de 3 erros seguidos (ajustável), os envios do perfil param e a pessoa é avisada.
- Os limites valem para o que o Farol envia. O que a pessoa envia por conta própria conta no total, mas nunca é bloqueado.

**Envio incerto**
- Se a conexão cair ou o navegador fechar no meio, ninguém sabe se a candidatura saiu. Ela fica como **incerta**, conta nos limites e espera a pessoa dizer se saiu. O Farol não tenta de novo sozinho.
- **Cada candidatura tem no máximo um envio sem desfecho.** Enquanto um envio está em andamento ou incerto, nada da mesma candidatura é aprovado, entra na fila ou sai, seja pela tela, pela extensão ou pelo agendador. Aprovar, reservar, registrar, mudar de etapa e excluir usam a mesma trava dos limites, para um não atropelar o outro.
- Vale o primeiro desfecho que chegar: a confirmação do site ou do Gmail, ou a resposta da pessoa.

**Registro**
- Cada envio guarda a data, o meio, quem aprovou, o endereço, os arquivos exatos, as respostas, o texto do e-mail e, com a extensão, a imagem da página de confirmação. O registro não muda depois.

## Consequências

- Preparar é rápido e automático; enviar continua sendo uma decisão da pessoa.
- Um envio pode atrasar por causa dos limites. A tela mostra o motivo e a hora prevista.
- Guardar as cópias ocupa espaço. O mesmo currículo enviado a várias vagas é guardado uma vez só, e os arquivos entram na cota da conta.
- Um envio incerto dá trabalho à pessoa, mas evita a candidatura duplicada.
