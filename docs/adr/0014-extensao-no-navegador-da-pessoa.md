# 0014 — Os formulários são preenchidos por uma extensão no navegador da pessoa

**Situação:** aceita · dezembro de 2026

## Contexto

Candidatar-se é preencher o mesmo formulário muitas vezes, em sites diferentes. Havia três caminhos para o Farol fazer isso:

- **API do sistema de vagas:** Greenhouse, Lever e Ashby recebem candidaturas por API, mas só com a chave da empresa contratante. A Gupy só oferece API a empresas clientes. Não há API oficial para o candidato.
- **Robô no servidor** (Playwright ou parecido): precisaria guardar a senha da pessoa em cada site, sairia de um endereço de datacenter e esbarraria em CAPTCHA, verificação em duas etapas e bloqueio de contas. Também não cabe na hospedagem gratuita.
- **Extensão no navegador da pessoa:** usa a sessão que ela já tem em cada site, na máquina dela, à vista dela.

## Decisão

- Uma **extensão para Chrome e Edge** (Manifest V3, pasta `extension/`) lê o formulário aberto como texto, pede as respostas ao Farol e escreve cada campo. O painel lateral mostra o que foi preenchido, o que conferir e o que falta a pessoa responder.
- **Ela para antes do Enviar.** O clique final é da pessoa. A exceção é opcional e vem desligada: nas candidaturas que a pessoa aprovou no Farol, a extensão pode clicar em Enviar quando a página não tem login, CAPTCHA, teste, aceite, resposta a conferir nem outra etapa, e dentro dos limites ([ADR 0016](0016-aprovacao-limites-e-envio-incerto.md)).
- **O envio só é registrado com prova:** a página de confirmação do site ou a resposta da pessoa. Se nada confirma, o painel pergunta se a candidatura saiu, e não supõe.
- **O código decide, a IA rascunha.** O campo é reconhecido por regras (`src/modules/applications/form`) e preenchido com o perfil ou com o banco de respostas. Só as perguntas novas vão para a IA, e o rascunho dela sempre pede conferência ([ADR 0012](0012-ia-le-e-o-codigo-decide.md)).
- **Dados sensíveis ficam em branco:** raça, gênero, deficiência, religião e afins nunca são preenchidos, enviados à IA nem guardados.
- **Sites que proíbem automação não são tocados.** No LinkedIn, Indeed, Glassdoor, Facebook, Instagram e X, a extensão só mostra os textos prontos para copiar.
- **Conexão por perfil:** cada navegador recebe um código próprio, do qual o Farol guarda só o resumo SHA-256. O código vale para um perfil, não abre o resto do Farol e deixa de valer na hora em que a pessoa desconecta.
- **O pacote sai do próprio Farol,** já com o endereço dele. A extensão só conversa com esse endereço.

## Consequências

- O Farol nunca vê nem guarda senhas de sites de vagas, e a candidatura sai do computador da pessoa, como se ela tivesse digitado.
- O computador precisa estar ligado e com o navegador aberto. No celular, a pessoa usa os textos prontos.
- Os formulários hospedados do Greenhouse, do Lever e do Ashby têm CAPTCHA: neles, o clique final é sempre da pessoa. O envio pela própria extensão serve para sites de empresas sem essas barreiras.
- Alguns sites recebem dados durante o preenchimento: o Lever envia o arquivo do currículo para leitura, o Greenhouse guarda o arquivo assim que ele é anexado, e o Ashby salva cada resposta. A autorização da extensão e a política de privacidade avisam disso.
- A extensão não está publicada na Chrome Web Store. Ela é instalada sem compactação, no modo do desenvolvedor, e as atualizações são manuais. A publicação exige conta de desenvolvedor, uma taxa única e revisão da loja.
- Um site que muda o formulário pode deixar campos sem preencher. Eles aparecem em "Falta você", nunca como prontos.
