# 0004 — Criptografia de campos e arquivos com AES-256-GCM e HKDF

**Situação:** aceita · dezembro de 2026

## Contexto

O pedido exige criptografia de informações sensíveis e gerenciamento seguro de chaves. Contato, telefone, endereço, dados do responsável e documentos pessoais não podem ficar legíveis num vazamento do banco ou do armazenamento.

## Decisão

- Uma chave mestra (`MASTER_KEY`, 32 bytes), da qual saem por HKDF-SHA256 três chaves independentes: campos, arquivos e HMAC.
- AES-256-GCM com IV aleatório. Cada valor carrega o identificador da chave e é ligado ao seu contexto (campo e perfil, ou chave do arquivo) por dados autenticados.
- Rotação: `MASTER_KEY_PREVIOUS` mantém os dados legíveis durante a troca, e `npm run keys:rotate` recriptografa campos, segredos do autenticador e arquivos.
- Códigos de recuperação do 2FA guardados como SHA-256 de valores aleatórios de cerca de 79 bits, sem depender da chave mestra.

## Consequências

- Um vazamento do banco ou dos arquivos sem a chave não expõe esses dados.
- Perder a chave torna os dados criptografados irrecuperáveis. A chave precisa de backup próprio, separado.
- A chave fica numa variável de ambiente. Um serviço de gerenciamento de chaves (KMS) pode ser adotado no futuro sem mudar o formato dos dados.
