# Resumos das fontes grandes

Estes arquivos são contas do Farol sobre dados públicos grandes demais para ler no servidor. Cada linha é um
número, com país, profissão, recorte e período. O arquivo original não é copiado para cá.

Para atualizar, rode na raiz do projeto e confira a diferença antes de versionar:

```bash
npm run market:snapshots
```

Para atualizar só algumas fontes:

```bash
npm run market:snapshots -- ashe jobbank
```

Se uma fonte mudar de formato e vier com poucas linhas, o comando avisa e mantém o arquivo atual.

| Arquivo | Origem | Números atuais | Licença |
| --- | --- | --- | --- |
| `bls.json` | [BLS](https://www.bls.gov/oes/), salários e projeções por profissão nos Estados Unidos, lidos no [O*NET OnLine](https://www.onetonline.org/) | Salários de maio de 2025, publicados em 15/05/2026, e projeções de 2025 a 2035 | Dados do BLS em domínio público. O*NET OnLine sob [CC BY 4.0](https://www.onetonline.org/help/license) |
| `onet.json` | [O*NET 31.1 Database](https://www.onetcenter.org/database.html), tecnologias pedidas e formação por profissão nos Estados Unidos | Versão 31.1, de novembro de 2026 | [CC BY 4.0](https://www.onetcenter.org/license_db.html) |
| `ashe.json` | [ONS, Annual Survey of Hours and Earnings](https://www.ons.gov.uk/employmentandlabourmarket/peopleinwork/earningsandworkinghours/datasets/occupation4digitsoc2010ashetable14), tabela 14, salários no Reino Unido | Provisórios de 2026, publicados em 15/10/2026 | [Open Government Licence 3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/) |
| `jobbank.json` | [Job Bank Wages](https://open.canada.ca/data/en/dataset/adad580f-76b0-4502-bd05-20c125de9116), salários no Canadá | Edição de 2026, publicada em 18/11/2026 | [Open Government Licence – Canada](https://open.canada.ca/en/open-government-licence-canada) |
| `so_salaries.json` | [Stack Overflow Developer Survey](https://survey.stackoverflow.co/), respostas individuais somadas por país, profissão e experiência | Pesquisa de 2025, publicada em 29/07/2025. Em 23/12/2026, a página oficial ainda não oferecia as respostas individuais de 2026 | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/) |

**Avisos das licenças**

- **O\*NET e BLS:** estes arquivos incluem informação do O*NET 31.1 Database e do O*NET OnLine, do U.S.
  Department of Labor, Employment and Training Administration (USDOL/ETA), usada sob a licença CC BY 4.0. O*NET®
  é marca da USDOL/ETA. O Farol adaptou os dados. A USDOL/ETA não aprovou, endossou nem testou essas mudanças.
- **Stack Overflow:** `so_salaries.json` é uma base derivada e fica sob a mesma licença, a ODbL 1.0. Quem a
  redistribuir precisa manter a licença e o crédito. Só entram grupos com 20 respostas ou mais, e nenhuma
  resposta individual.
- **Reino Unido:** contém informação do setor público licenciada sob a Open Government Licence v3.0.
- **Canadá:** contém informação licenciada sob a Open Government Licence – Canada.
