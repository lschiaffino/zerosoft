---
title: "Ramos condicionais no Flow: Se, Switch e Filtro"
description: "Quando usar Filtro, Se ou Switch para o flow fazer coisas diferentes conforme os dados, com exemplo de leads por valor, os 13 operadores e os limites reais."
date: "2026-12-19"
author: "zerosoft"
tags: ["flow", "zapier", "guia"]
---

Um formulário de contato traz três tipos de mensagem: gente que quer comprar, gente que precisa de suporte e spam. Se o flow trata tudo igual, alguém perde tempo lendo o que não é para si. A solução é lógica condicional: o flow olha os dados e escolhe um caminho.

O Zapier resolve isso com duas peças, Filter e Paths, e [o blog deles as explica](https://zapier.com/blog/zapier-paths-conditional-workflows/) com a mesma ideia: o filtro decide se o Zap continua ou para, e o Paths divide uma mesma execução entre vários resultados possíveis. O Flow tem três nós para o mesmo trabalho (Filtro, Se e Switch). Aqui vai quando usar cada um, como se configuram e que limites têm hoje.

## Os três nós em uma linha

- **Filtro**: segue só se as condições forem atendidas. Se não, o ramo é cortado e a execução termina ali.
- **Se**: tem duas saídas, Verdadeiro e Falso. Serve para um "isto ou aquilo".
- **Switch**: compara um valor com uma lista de casos. Cada caso tem sua saída, mais uma saída "Padrão" para o que não bate com nenhum.

A regra prática: se você não se importa com o que acontece com o que não passa, use Filtro. Se quer fazer algo diferente em cada caso, use Se (dois caminhos) ou Switch (três ou mais).

## Como as condições são montadas

Filtro e Se usam o mesmo editor. Cada condição tem três partes: um valor à esquerda, um operador e um valor à direita. Os valores aceitam templates, por exemplo `{{trigger.body.amount}}` ou `{{nodes.classify.output.category}}`.

Com **Adicionar condição** você soma quantas precisar, e o seletor **Atender** define como se combinam: "Todas as condições" ou "Qualquer condição". Há um só modo por nó. Se precisar de "A e (B ou C)", encadeie dois nós: um com B ou C em "Qualquer" e depois outro com A.

Os 13 operadores:

| Operador | O que faz |
|---|---|
| `equals`, `not_equals` | Se os dois lados são números, compara como números (`10` e `10.0` são iguais); senão, como texto. |
| `contains`, `not_contains` | Em texto ignora maiúsculas. Se o valor é uma lista, procura um elemento igual. |
| `starts_with` | Texto que começa com outro, sem diferenciar maiúsculas. |
| `gt`, `gte`, `lt`, `lte` | Comparação numérica. Se algum dos lados não é número, a condição dá falso. |
| `exists`, `not_exists` | O valor existe ou não (vazio conta como inexistente). |
| `is_true`, `is_false` | `true`, `"true"`, `1` e `"1"` contam como verdadeiros. |

Dois detalhes que evitam confusão. Um nó sem condições dá sempre verdadeiro, então um Filtro vazio deixa tudo passar. E as comparações numéricas falham em silêncio para "falso": se `{{trigger.body.amount}}` chega como `"R$ 1.200"`, o símbolo e o ponto fazem com que não seja um número, e um `gt` contra 1000 nunca é atendido. Limpe o dado antes (com um nó Set ou de código) ou confira com uma execução a seco.

## Exemplo: leads conforme o valor

Um webhook recebe pedidos de orçamento com um campo `amount`. Você quer três tratamentos: acima de 5.000 vai para uma pessoa, entre 1.000 e 5.000 para outra, e o resto fica numa tabela para revisar uma vez por semana.

1. **Trigger de webhook**, com o formulário apontando para a URL dele.
2. **Filtro** com uma condição: `{{trigger.body.email}}` `exists`. Corta os envios sem email antes que gastem qualquer coisa.
3. **Se** com `{{trigger.body.amount}}` `gte` `5000`.
4. Por **Verdadeiro**: um nó de email para o responsável pelas contas grandes.
5. Por **Falso**: um segundo **Se** com `{{trigger.body.amount}}` `gte` `1000`. Verdadeiro manda email ao outro responsável; Falso adiciona uma linha a uma tabela do Flow.

Dois Se em cadeia dão três caminhos. Com faixas numéricas essa é a forma natural, porque o Switch compara igualdade exata e não entende "maior que".

## Exemplo: classificar com IA e distribuir com Switch

Quando a decisão é de texto e não numérica, o Switch fica mais legível. O template `classifyInbound` que vem com o Flow faz exatamente isso: um nó de IA em modo classificar põe cada mensagem numa categoria (Vendas, Suporte ou Cobrança) e um Switch lê `{{nodes.classify.output.category}}`.

No Switch você cadastra os casos como lista, um por linha com **Adicionar caso**: `Sales` e `Support`. Cada um gera uma saída (Caso 1, Caso 2) e todo o resto sai por **Padrão**. No template, Cobrança cai ali.

A comparação é de texto exato, depois de resolver os templates. `Sales` e `sales` são casos diferentes, então, se a categoria vem de uma IA, defina as categorias com a mesma grafia dos casos. E como a saída Padrão sempre existe, ligue ela a algo: um aviso a uma pessoa serve para você saber que apareceu um valor que não previu.

## O que acontece com o que é cortado

Quando um Filtro não deixa passar, o passo fica registrado como cortado ("Parou aqui" no histórico) e a execução segue pelos outros ramos, se houver. Um corte não dispara tentativas nem o ramo de erro, então não precisa procurar falha onde só houve dados que não atenderam.

Os ramos que saem de um mesmo nó rodam em ordem, um depois do outro. Se dois ramos precisam terminar juntos, o nó **Merge / Aggregate** espera todos os nós ligados a ele rodarem e executa uma única vez. Por isso não convém ligá-lo às duas saídas de um Se: uma delas nunca roda e o Merge fica sem executar.

## Teste antes de ativar

O botão **Rodar a seco** executa o flow sem mandar emails nem alterar nada nos seus apps. As condições, os passos de dados e os de IA rodam de verdade, então você vê por qual ramo sai cada dado de teste. Teste um caso por ramo e um extra com um campo vazio.

## O que ainda não existe

O Flow não tem grupos de condições aninhados dentro de um mesmo nó (resolve-se encadeando, como acima). O Switch compara por igualdade, sem faixas nem curingas. E cada caso soma uma saída ao canvas: com muitos casos o flow fica difícil de ler, e aí convém dividi-lo em dois.

## Custo

Self-host custa $0 e as execuções não são medidas. No zerosoft Cloud você paga por uso (cliques, reservas, emails e armazenamento) e os assentos não são cobrados, então adicionar ramos não soma uma linha à fatura por si só. Para saber como o Zapier conta os passos, veja [quantas tarefas uma automação consome](/blog/cuantas-tareas-gasta-una-automatizacion).

Se você vem do Zapier, a [comparação completa](/compare/zerosoft-vs-zapier) mostra o que o Flow tem e o que falta. Para o caso em que um ramo falha em vez de ser cortado, siga com [quando um flow falha](/blog/cuando-un-flow-falla), e para decidir o que automatizar primeiro, [o que automatizar primeiro](/blog/que-automatizar-primero). Tudo está no [Flow](/products/flow).
