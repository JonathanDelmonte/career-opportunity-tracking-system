# 0032 — As vagas da ONU vêm da lista oficial, e o nível diz quem pode concorrer

**Situação:** aceita · dezembro de 2026

## Contexto

O pedido original quer vagas de organizações internacionais, e nenhuma fonte conectada as trazia.

- **A ONU oferece uma lista oficial para leitura automática.** O portal UN Careers publica em RSS as vagas abertas do Secretariado e dos órgãos que usam o mesmo sistema, sem chave. Em 26 de dezembro de 2026 eram 476 itens, em 0,5 MB.
- **A lista traz só um resumo.** Ela informa cargo, nível, lugar, órgão e prazo. O texto do anúncio fica numa página que exige JavaScript, e o portal não documenta outro meio de lê-lo.
- **Os [termos da ONU](https://www.un.org/en/about-us/terms-of-use) permitem o uso pessoal e não comercial,** sem direito de revender, redistribuir ou compilar o conteúdo.
- **O nível da vaga já decide quem pode concorrer.** A ONU publica [o que cada nível exige](https://careers.un.org/job-level?language=en): escolaridade, anos de experiência e se a contratação é internacional, local ou só para quem tem a nacionalidade do país.

## Decisão

- **O Farol lê a lista inteira a cada 6 horas,** uma vez para toda a instalação. A ONU não recebe o que as pessoas procuram, e o Farol não abre as páginas das vagas.
- **Uma tabela por nível completa o que o resumo não diz.** Ela dá a escolaridade mínima e diz se a ONU trata do visto. O texto da vaga explica quem pode concorrer e, nos estágios, avisa que não há pagamento e que viagem, visto e moradia ficam por conta de quem vai.
- **Vagas para quem já está dentro ficam de fora.** São as que só aceitam funcionários ou candidatos já aprovados num cadastro da ONU. A leitura informa quantas foram.
- **A vaga diz que é um resumo** e pede o [texto completo](0033-a-pessoa-cola-o-texto-da-vaga.md) a quem se interessar.
- **O prazo aparece no dia em que ele vence** no horário de Nova York, que é o usado pela ONU.
- **As vagas da ONU não entram nos números de mercado.** Elas não representam nenhum país, e os termos não permitem compilar o conteúdo.
- **Os testes usam vagas fictícias no formato real.** O repositório é público, e copiar os anúncios seria redistribuí-los.

## Consequências

- Um produto pago precisa da autorização da ONU para manter a fonte. O aviso está nos termos dela, em Configurações › Integrações, e em [07 — Custos](../07-custos.md).
- UNICEF, PNUD, OMS e outras agências têm portais próprios e não entram.
- Se a ONU mudar o formato da lista ou o significado de um nível, a leitura falha ou a tabela fica desatualizada. As vagas já guardadas continuam como estavam.
- Quase todo cargo internacional aparece como "com condições" para quem não tem a cidadania do lugar, porque a contratação depende de um visto.
