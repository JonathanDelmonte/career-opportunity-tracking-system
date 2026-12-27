# Decisões de arquitetura (ADRs)

Cada registro descreve o contexto, a decisão e as consequências. Uma decisão substituída continua aqui, marcada como substituída.

| Nº | Decisão | Situação |
| --- | --- | --- |
| [0001](0001-monolito-modular.md) | Monólito modular em Next.js | Aceita |
| [0002](0002-postgresql-e-prisma.md) | PostgreSQL com Prisma | Aceita |
| [0003](0003-sessoes-no-banco.md) | Sessões guardadas no banco | Aceita |
| [0004](0004-criptografia-aes-gcm-hkdf.md) | Criptografia de campos e arquivos com AES-256-GCM e chaves derivadas por HKDF | Aceita |
| [0005](0005-sem-redis-na-fase-1.md) | Sem Redis na primeira versão | Aceita |
| [0006](0006-conectores-somente-fontes-oficiais.md) | Conectores só com fontes oficiais ou abertas | Aceita |
| [0007](0007-ia-multiprovedor-com-chaves-do-usuario.md) | IA com vários provedores e chaves de cada conta | Aceita |
| [0008](0008-arquivos-no-banco-na-hospedagem-gratuita.md) | Arquivos no próprio banco na hospedagem gratuita | Aceita |
| [0009](0009-agendador-gratuito-a-cada-30-minutos.md) | Agendador gratuito a cada 30 minutos, com Buscar agora e alternativas | Aceita |
| [0010](0010-alertas-por-email-com-apps-script.md) | Alertas de vagas por e-mail com Apps Script na conta da pessoa | Aceita |
| [0011](0011-vagas-globais-e-resultados-por-perfil.md) | Vagas públicas guardadas uma vez e resultados por perfil | Aceita |
| [0012](0012-ia-le-e-o-codigo-decide.md) | A IA lê e aponta evidências; o código decide a nota e confere o texto | Aceita |
| [0013](0013-leitura-de-curriculo-por-numero-de-linha.md) | Na importação, a IA aponta as linhas do currículo e o código copia | Aceita |
| [0014](0014-extensao-no-navegador-da-pessoa.md) | Os formulários são preenchidos por uma extensão no navegador da pessoa | Aceita |
| [0015](0015-candidatura-por-email-pelo-gmail-da-pessoa.md) | Candidaturas por e-mail saem do Gmail da pessoa, por um script dela | Aceita |
| [0016](0016-aprovacao-limites-e-envio-incerto.md) | Nada sai sem aprovação, todo envio cabe nos limites e um envio incerto nunca se repete sozinho | Aceita |
| [0017](0017-eventos-de-fontes-abertas-e-da-propria-pessoa.md) | Eventos vêm de fontes abertas e do que a própria pessoa traz | Aceita |
| [0018](0018-calendario-proprio-e-assinatura-por-endereco-privado.md) | Calendário e lembretes próprios, com assinatura por endereço privado em vez de OAuth | Aceita |
| [0019](0019-eventos-publicos-privados-e-aviso-de-mudancas.md) | Eventos públicos guardados uma vez, eventos privados por perfil e aviso do que muda | Aceita |
| [0020](0020-numeros-de-mercado-com-fonte-data-e-confianca.md) | Todo número de mercado tem fonte, data e confiança, e as vagas do Farol são só uma amostra | Aceita |
| [0021](0021-ranking-de-paises-explicado-e-por-perfil.md) | O ranking de países parte do que sobra do salário e da situação de cada perfil | Aceita |
| [0022](0022-relatorio-guarda-os-numeros-e-a-ia-so-escreve.md) | O relatório guarda os números do dia, e a IA só escreve o que o código confere | Aceita |
| [0023](0023-cada-leitura-declara-o-que-cobriu.md) | Cada leitura declara que parte da fonte cobriu, e só nela uma vaga ausente é encerrada | Aceita |
| [0024](0024-avisos-por-canais-da-propria-pessoa.md) | Os avisos saem do Farol por canais da própria pessoa: aparelhos, Gmail e bot do Telegram | Aceita |
| [0025](0025-gravar-num-calendario-proprio-com-o-login-da-pessoa.md) | O Farol grava num calendário próprio, na conta da pessoa, com um aplicativo de login dela | Aceita |
| [0026](0026-o-farol-nao-recebe-acesso-a-caixa-do-gmail.md) | O Farol reconhece respostas por e-mail, sem receber acesso ao Gmail e sem mudar nada sozinho | Aceita |
| [0027](0027-provedores-novos-e-modelo-local.md) | A IA ganha provedores com cota gratuita e aceita um modelo no computador da pessoa | Aceita |
| [0028](0028-ler-so-o-que-mudou-e-so-o-que-aparece.md) | As buscas leem do banco só o que mudou, e as telas só o que mostram | Aceita |
| [0029](0029-a-vaga-guarda-a-area-e-as-palavras.md) | A vaga guarda a área e as palavras, e o banco faz o filtro | Aceita |
| [0030](0030-a-pesquisa-avulsa-pergunta-na-hora-e-conta-o-que-perguntou.md) | A pesquisa avulsa pergunta às fontes na hora e conta o que perguntou | Aceita |
| [0031](0031-escolaridade-da-vaga-e-paginas-do-iel.md) | A vaga diz a escolaridade que pede, e o IEL entra pelas páginas que ele libera | Aceita |
| [0032](0032-vagas-da-onu.md) | As vagas da ONU vêm da lista oficial, e o nível diz quem pode concorrer | Aceita |
| [0033](0033-a-pessoa-cola-o-texto-da-vaga.md) | Quando só chega o resumo, a pessoa cola o texto da vaga | Aceita |
| [0034](0034-testes-de-tela-com-um-comando.md) | Os testes de tela rodam com um comando, sem internet | Aceita |
