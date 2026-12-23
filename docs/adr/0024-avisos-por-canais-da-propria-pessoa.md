# 0024 — Os avisos saem do Farol por canais da própria pessoa, um por um

**Situação:** aceita · dezembro de 2026

## Contexto

Até a Fase 6, um lembrete de entrevista só aparecia para quem abrisse o Farol. Para tirar o aviso de lá, havia estas opções:

- **Serviço de e-mail transacional:** pede um domínio próprio verificado e mais uma empresa lendo o texto.
- **Gmail com senha de aplicativo:** obriga o Farol a guardar uma senha de outra plataforma.
- **WhatsApp:** a [API oficial](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started) exige conta comercial na Meta e um [número só para isso](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-phone-numbers/phone-numbers). Fora das 24 horas seguintes a uma mensagem da pessoa, só passam [modelos aprovados](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/overview), [cobrados por entrega](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing).
- **Web Push:** padrão aberto, gratuito e sem cadastro, no celular e no computador.
- **Bot do Telegram:** gratuito, criado pela própria pessoa em dois minutos.

## Decisão

- **Três canais, todos da pessoa:** os aparelhos dela (Web Push), o e-mail da conta, pelo mesmo script do Gmail que envia as candidaturas, e um bot do Telegram criado por ela. O WhatsApp fica de fora, e a tela explica por quê.
- **Tudo começa desligado.** Cada canal tem a própria autorização, com o texto do que sai e por onde passa. Desligar apaga o que o Farol guardava dele.
- **O aviso é um só.** O que sai é a mesma `Notification` que já aparece dentro do Farol. `NoticeDelivery` é a fila: um envio por aviso e canal. O que a pessoa já leu no Farol não sai.
- **A pessoa escolhe assunto por assunto,** para a conta, para um perfil ou numa operação. Horário de silêncio, resumo diário por e-mail e um modo discreto, que não diz o assunto, completam as escolhas.
- **O Web Push é código do projeto,** sobre o `crypto` do Node: são duas normas curtas ([RFC 8291](https://datatracker.ietf.org/doc/html/rfc8291) e [RFC 8292](https://datatracker.ietf.org/doc/html/rfc8292)), e o teste confere byte a byte o exemplo publicado na primeira.
- **O servidor só fala com serviços de entrega conhecidos.** O endereço vem do navegador. Sem essa lista, alguém poderia apontá-lo para uma rede interna.

## Consequências

- No iPhone e no iPad, o push só existe depois de instalar o Farol na Tela de Início (iOS 16.4 ou mais novo). A tela ensina.
- O e-mail depende do Gmail conectado em algum perfil e divide com as candidaturas o limite diário da conta Google. Os avisos param quando restam 20 envios.
- O texto do Telegram fica nos servidores dele, sem criptografia de ponta a ponta. No push, o serviço de entrega vê o destino e o tamanho, mas não o texto.
- Um aviso sai logo depois do que o gerou. O que falha tenta de novo na rodada do agendador: sem `CRON_SECRET`, não há nova tentativa.
- Avisos de um perfil de adolescente sem a autorização do responsável não saem do Farol.
