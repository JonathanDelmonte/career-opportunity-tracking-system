# 0008 — Arquivos no próprio banco na hospedagem gratuita

**Situação:** aceita · dezembro de 2026

## Contexto

A hospedagem gratuita escolhida para o uso pessoal é a Vercel (plano Hobby) com banco Neon (plano Free). As funções da Vercel não têm disco permanente, e cada requisição e cada resposta tem no máximo 4,5 MB. O driver de disco da Fase 1 não funciona ali.

As alternativas eram um armazenamento compatível com S3 (Cloudflare R2, com 10 GB grátis) ou guardar os arquivos no próprio PostgreSQL. O R2 exige mais uma conta e mais credenciais para guardar e proteger, para um volume que, no uso pessoal, cabe no banco.

## Decisão

- Novo driver `database`: os arquivos vão para a tabela `StoredFile`, já criptografados com AES-256-GCM e a mesma chave de arquivos do driver de disco. O contexto autenticado (AAD) é a chave de armazenamento, como no disco.
- O driver é escolhido por `STORAGE_DRIVER`. Na Vercel, o padrão é `database`; nos demais casos, `local`.
- Na Vercel, o limite cai para 4 MB por arquivo. Com o driver `database`, o limite por conta cai para 100 MB, porque o plano gratuito da Neon tem 1 GB por projeto para dados e arquivos.
- A interface do formulário confere o tamanho antes do envio, para a pessoa não receber o erro genérico da plataforma.

## Consequências

- A implantação gratuita precisa de dois serviços, não de três, e o backup do banco já inclui os arquivos.
- Os arquivos ocupam o espaço e a transferência do plano gratuito do banco. Para volumes maiores, um driver compatível com S3 pode entrar sem mudar os módulos, porque todos usam a mesma interface.
- Sem chave estrangeira entre `Document` e `StoredFile`: os mesmos pontos que apagavam o arquivo no disco (exclusão de documento, de perfil e de conta) apagam a linha. Os testes de integração cobrem os três casos e a rotação da chave mestra.
