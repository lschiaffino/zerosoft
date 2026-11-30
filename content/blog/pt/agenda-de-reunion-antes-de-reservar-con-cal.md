---
title: "Peça a pauta na hora de reservar: perguntas prévias no Cal"
description: "Como fazer cada reunião chegar com tema, contexto e objetivo: perguntas na página de reserva, um lembrete com workflows e onde ler as respostas."
date: "2026-11-30"
author: "zerosoft"
tags: ["cal", "reuniões", "pauta"]
---

A maioria das reuniões de equipe começa com cinco minutos de "então, sobre o que íamos falar?". Quem agendou sabe o assunto, quem recebeu o pedido não. A pauta fica numa mensagem solta que ninguém acha na hora da reunião.

Guias de reuniões, como o [da Calendly sobre como conduzir uma reunião de equipe](https://calendly.com/blog/how-to-run-a-team-meeting), concordam que a pauta precisa existir antes da reunião. Aqui vai uma versão que você monta com o Cal: a pauta é pedida no momento em que alguém reserva, e as respostas ficam guardadas junto da reserva.

## Por que pedir na hora de reservar

Quem acabou de escolher um horário já decidiu falar com você. É o momento em que mais topa responder duas ou três perguntas. Se você esperar o email de acompanhamento, a resposta chega tarde ou não chega.

Pedir na reserva tem três efeitos concretos:

- Você descobre se a reunião é necessária. Alguns pedidos se resolvem com um link.
- Você chega com o contexto lido, e uma reunião de 30 minutos rende como uma de 45.
- Você pode direcionar: um tema de cobrança não deve cair no mesmo anfitrião de um tema técnico.

## Passo 1: três perguntas, não dez

Em **Cal → Event types**, abra o tipo de evento e procure **Perguntas personalizadas**. Cada pergunta tem rótulo, tipo e se é obrigatória. Os tipos disponíveis são: texto, texto longo, número, telefone, sim/não, lista suspensa, opção única e caixas múltiplas. As de opções aceitam até 50 opções.

Um conjunto que funciona para uma reunião de trabalho:

1. **O que você quer resolver nesta reunião?** Texto longo, obrigatória.
2. **Que tipo de reunião é?** Lista suspensa: "Decidir algo", "Revisar andamento", "Pedir ajuda", "Nos conhecermos". Obrigatória.
3. **Há algum documento que devemos ler antes?** Texto, opcional. Peça um link.

A segunda pergunta é a que mais ajuda a organizar. Com quatro opções fixas você consegue buscar e filtrar depois. Com texto livre só dá para ler.

Uma regra prática: cada pergunta obrigatória tira um pouco de conversão da reserva. Deixe obrigatória só a que você não conseguiria trocar por uma conversa de dois minutos no início.

## Passo 2: coloque o contexto na descrição

O tipo de evento tem um campo de descrição. Use para dizer ao convidado o que vai acontecer e o que levar. Um exemplo para uma revisão semanal:

> Revisão de 30 minutos. Nos primeiros cinco revisamos o que ficou da semana passada, depois seguimos pelos seus temas na ordem em que você os anotou. Se precisar de uma decisão, escreva na primeira pergunta.

Duas frases bastam. O importante é que o convidado leia o que se espera dele antes de chegar às perguntas.

## Passo 3: preencher as respostas de antemão

As perguntas aceitam valores vindos da URL da página de reserva. Se você compartilhar um link como `/book/seu-handle/revisao?tipo=Pedir%20ajuda`, a lista já aparece com a opção escolhida, desde que o valor coincida com uma das opções. Serve para botões diferentes do seu site que apontam para o mesmo tipo de evento, ou para links dentro de um email.

Os [formulários de roteamento](/blog/formularios-de-ruteo-en-cal) usam o mesmo mecanismo: perguntam primeiro e enviam a pessoa ao evento certo com as respostas já preenchidas, para que ela não responda duas vezes.

## Passo 4: um lembrete que repita a pauta

Um workflow do Cal envia um email antes da reunião. Os passos podem ir ao convidado ou ao anfitrião, X minutos antes ou depois do início, cada um com seu assunto e corpo. São até 10 passos por tipo de evento. As variáveis disponíveis incluem `{{guest.name}}`, `{{host.name}}`, `{{event.title}}`, `{{start}}`, `{{end}}`, `{{link}}`, `{{manage}}` e `{{reconfirm}}`.

Um passo para o convidado, 24 horas antes (1440 minutos):

> **Assunto:** Amanhã: {{event.title}}
>
> Oi {{guest.name}}, nos vemos {{start}}. Se quiser que vejamos algo específico, responda este email com o tema antes da reunião. Se não puder mais, altere ou cancele aqui: {{manage}}

E um para você, 60 minutos antes:

> **Assunto:** Em uma hora: {{event.title}}
>
> Abra a reserva em Cal → Bookings e leia as respostas antes de entrar.

Um detalhe importante: as respostas às perguntas ainda não estão entre as variáveis dos workflows. Por isso o lembrete ao anfitrião manda ler a reserva em vez de copiar o texto. Além disso, os workflows saem do cron de hora em hora, então um email pode chegar até uma hora depois do programado. Para um lembrete de 24 horas não importa, para um de 10 minutos importa.

Se você ativar passos, eles substituem o lembrete padrão de 24 horas. Tenha isso em mente para não ficar sem nenhum. Mais sobre sequências em [menos faltas em reuniões com o Cal](/blog/menos-ausencias-en-reuniones-con-cal).

## Passo 5: ler as respostas

As respostas ficam guardadas com a reserva. Você as encontra em três lugares:

- **Cal → Bookings**: ao abrir os detalhes de uma reserva aparece a seção Respostas. Dá para buscar e filtrar por status e data.
- **Webhooks e API**: o payload de `booking.created` inclui `answers`, e `GET /api/v1/calendar/bookings` as devolve, então você pode enviá-las a uma nota ou a um ticket.
- **Exportação CSV**: as respostas vão em uma coluna.

O último importa se você faz uma revisão mensal. Exporte, filtre pela pergunta do tipo de reunião e veja quantas foram "Pedir ajuda". Se for metade, talvez você precise de um documento de perguntas frequentes, não de mais reuniões.

## Uma pauta compartilhada para a reunião em si

As respostas são o ponto de partida. Para a reunião, crie uma nota no Docs ou no Notes com três títulos: decisões, tarefas e temas para a próxima. Cole as respostas do convidado no topo. Ao terminar, cada tarefa sai com responsável e data. As ações maiores podem ir para o Track. Contamos isso em [notas de reunião que viram tarefas](/blog/notas-de-reunion-que-terminan-en-tareas).

## O que o Cal ainda não faz

- As respostas não podem ser inseridas nos emails de workflow.
- Não existe um campo "pauta" separado: é uma pergunta como qualquer outra.
- O resumo da reunião é feito pelo Calls, não pelo Cal, e por enquanto só entra em reuniões do Google Meet.

## Resumo

1. Três perguntas, uma delas com opções fixas.
2. Uma descrição de duas frases no tipo de evento.
3. Um workflow 24 horas antes que peça o tema por email.
4. Ler as respostas em Bookings antes de entrar.
5. Exportar o CSV uma vez por mês e ajustar as perguntas.

O código do Cal é aberto, então você pode conferir como as respostas são guardadas, e no self-host elas ficam no seu banco. Se você vem de outra ferramenta, [migrar da Calendly para o Cal](/blog/migrar-de-calendly-a-cal) leva alguns minutos.
