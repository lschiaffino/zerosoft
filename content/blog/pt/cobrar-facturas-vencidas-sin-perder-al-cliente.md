---
title: "Cobrar faturas vencidas sem perder o cliente"
description: "Uma sequência de cobrança em quatro passos para equipes pequenas, com textos prontos para copiar, e como deixá-la rodando no Books com lembretes por dias de atraso, extrato do cliente e aging de recebíveis."
date: "2026-11-29"
author: "zerosoft"
tags: ["books", "cobrança", "faturamento"]
---

Uma fatura vencida quase nunca é um cliente que não quer pagar. Em geral é uma fatura que caiu na caixa errada, um pagamento esperando uma aprovação ou um e-mail enterrado debaixo de outros quarenta. Cobrar bem é, principalmente, facilitar o pagamento e fazer o aviso sair no prazo, sem que ninguém da equipe precise lembrar.

Este post propõe uma sequência de quatro passos, com textos que você pode copiar, e mostra como deixá-la rodando no Books, o app de faturamento e contabilidade da zerosoft. Um aviso antes de seguir: o Books ainda aparece como "Em breve" no site. O código está no repositório AGPL e o que descrevemos aqui é o que ele faz hoje, mas ainda não dá para abrir uma conta no zerosoft Cloud para usá-lo.

## A sequência: quatro contatos, cada um mais firme

Os guias de cobrança da Xero, como [este](https://www.xero.com/ie/guides/chasing-outstanding-invoices/), concordam em escalar por etapas: primeiro um aviso amigável, depois algo mais formal, uma ligação e só no fim a cobrança externa. Os prazos mudam por país, e tudo bem. O importante é que a escada exista e que cada degrau chegue cedo. Esta é a versão que usaríamos para um negócio de serviços com vencimento em 15 ou 30 dias.

| Contato | Quando | Canal | Tom |
|---|---|---|---|
| 1 | 3 dias após o vencimento | E-mail | Aviso, supõe um descuido |
| 2 | 10 dias depois | E-mail | Firme, pede data de pagamento |
| 3 | 20 dias depois | Ligação ou WhatsApp | Humano, pergunta o que houve |
| 4 | 30 dias depois | E-mail | Formal, com consequências |

Os contatos 1, 2 e 4 podem ser automatizados. O 3 não: é o único que precisa de uma pessoa, e por isso é o que mais recebe.

## Textos para cada contato

**Contato 1: aviso (dia 3)**

> Oi Marta, escrevo sobre a fatura 0001-00123 de R$ 4.800, que venceu no dia 12. Segue o link para ver e pagar. Se você já pagou, me avise que eu dou baixa.

**Contato 2: firme (dia 10)**

> Marta, a fatura 0001-00123 continua aberta, com 10 dias de atraso. Você me confirma para quando fica o pagamento? Se algo está travando (um pedido de compra, um dado fiscal), me diga e eu resolvo hoje.

**Contato 3: ligação (dia 20)**

Três perguntas, nesta ordem: a fatura chegou até vocês, tem algo errado nela, quando podem pagar? Anote a data prometida e, se ela mudar, anote a nova.

**Contato 4: formal (dia 30)**

> Marta, a fatura 0001-00123 completa 30 dias de atraso. Se não recebermos o pagamento até sexta, vamos pausar os serviços ainda por entregar. Aqui está o extrato com tudo o que está em aberto.

Duas regras valem para os quatro: um único pedido por mensagem e um link direto para algo que possa ser pago. Um e-mail que diz "regularize sua situação" sem link gera outro e-mail de volta.

## O que o Books automatiza

Em Configurações, na aba **Lembretes de pagamento**, você define os dias após o vencimento em que sai cada aviso, até cinco, separados por vírgula. Se você não mexer em nada, os valores são 3, 10 e 30 dias e os lembretes ficam ligados.

Para a sequência acima você coloca `3, 10, 30`. O contato 3 fica de fora de propósito: é a ligação.

Como se comporta, segundo o código:

- Uma vez por hora, um processo marca como **vencidas** as faturas emitidas cuja data de vencimento já passou.
- Para cada fatura vencida, envia o lembrete n quando os dias de atraso chegam ao valor n da sua lista. Nunca envia dois no mesmo dia, mesmo que o processo rode várias vezes.
- Só sai se o contato tem e-mail e a fatura tem o link público vigente. Se você revogou o link, não há lembrete.
- Cada envio fica no registro de auditoria ("Lembrete enviado") e a fatura guarda quantos lembretes saíram.
- Se o envio falha, o contador volta atrás e tenta de novo na próxima rodada.

O que ainda não existe, para você não esperar demais: o texto do lembrete é fixo (diz o número da fatura, o total, a data de vencimento e o saldo pendente) e não se edita pelo app. Também não há lembretes por WhatsApp nem cálculo automático de juros de mora. Se quiser uma mensagem diferente para o contato 4, você a envia do seu e-mail com o link do extrato.

## Veja tudo junto com o aging de recebíveis

Antes de decidir para quem ligar, abra o relatório **Antiguidade de saldos a receber**. Ele agrupa o que cada cliente deve em cinco faixas: em dia, 1 a 30 dias, 31 a 60, 61 a 90 e mais de 90.

Uma rotina de dez minutos, uma vez por semana:

1. Ordene pela faixa mais antiga. Clientes com saldo em "61 a 90" ou mais vão primeiro, mesmo que o valor seja pequeno.
2. Veja quem tem três faturas em "1 a 30". Um cliente com várias faturas recém vencidas costuma ter um problema de processo, não de dinheiro.
3. Para cada cliente a ligar, abra o **extrato**: lista faturas, pagamentos e notas de crédito com saldo acumulado, e pode ser enviado por e-mail ou baixado em CSV.

O extrato tem ainda um **portal do cliente**: um link privado onde a pessoa vê o que deve e abre suas faturas em aberto para pagar, sem criar usuário. Você pode revogá-lo quando quiser. O pagamento online pela fatura funciona com Stripe e Mercado Pago, mas fica como parcial na nossa tabela de paridade com a Xero e depende de você conectar sua conta em Configurações.

## Ligando a cobrança ao resto da suíte

Quando uma fatura vence, o Books emite o evento `books.invoice.overdue` com os dias de atraso, e o Flow o oferece como gatilho ("Books: fatura vencida"). O útil é fazer o contato 3 não depender da memória de ninguém: chega um aviso concreto ("ligar para a Marta sobre a 0001-00123, 20 dias de atraso") em vez de um relatório que ninguém abre. Que ações você encadeia depois depende do que o seu flow suporta.

## Antes de cobrar: reduza o que vence

Quase toda a cobrança se evita com três decisões na emissão:

- **Prazo curto e explícito.** Coloque o vencimento na fatura e no orçamento aceito. O Books guarda as condições de pagamento por documento.
- **Fatura com link de pagamento.** Uma fatura paga em dois cliques é paga antes de uma que pede transferência e comprovante.
- **Faturas recorrentes** para o que se repete todo mês: o cliente sempre recebe na mesma data e se acostuma.

## Com seus dados e no seu servidor

Uma vantagem concreta de o Books ser open source: a lógica de cobrança é código que você pode ler. Os dias, o momento exato do aviso e o que conta como vencido estão no repositório, não numa caixa preta. Se você roda no seu servidor, a lista de quem deve a você e a quem você deve fica no seu banco de dados, e você pode exportá-la quando quiser.

## Resumo para levar

1. Defina quatro contatos com datas e deixe para a máquina os que não precisam de uma voz.
2. Coloque `3, 10, 30` nos lembretes e reserve a ligação para o dia 20.
3. Revise o aging de recebíveis uma vez por semana.
4. Envie sempre um link que possa ser pago.
5. Anote a data prometida em cada ligação e confira.
