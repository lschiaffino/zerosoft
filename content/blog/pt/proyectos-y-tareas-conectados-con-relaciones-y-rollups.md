---
title: "Projetos e tarefas conectados com relações e rollups no Docs"
description: "Como montar duas bases no Docs, Projetos e Tarefas, ligá-las com uma relação e calcular o andamento de cada projeto com um rollup. Passo a passo, com a fórmula e as diferenças em relação ao Notion."
date: "2026-12-05"
author: "zerosoft"
tags: ["docs", "bancos de dados", "projetos", "playbook"]
---

Uma lista de tarefas funciona até você ter mais de três projetos. Depois surgem as perguntas de sempre: quanto cada um avançou, quais tarefas estão atrasadas, quem está sobrecarregado. A resposta é a mesma em quase todas as ferramentas: dois bancos de dados conectados, um de projetos e um de tarefas.

O [guia do Notion sobre relações e rollups](https://www.notion.com/help/guides/using-relation-and-rollup-properties) explica essa montagem com uma relação entre Tarefas e Projetos e um rollup que calcula o andamento. O Docs tem as mesmas peças. Esta é a versão para o Docs, com os passos exatos, uma fórmula para o andamento e uma lista honesta do que muda.

## O que você terá no final

- Um banco **Projetos** com status, responsável, datas e uma coluna de andamento que se calcula sozinha.
- Um banco **Tarefas** em que cada tarefa aponta para o seu projeto.
- Uma visão de quadro por status, uma de timeline para os projetos e uma de "minhas tarefas" filtrada.

Tudo dentro de páginas do Docs, no mesmo workspace, sem plugins.

## Passo 1: o banco de Projetos

Crie uma página e digite `/database`. O Docs começa com três propriedades: nome, status e data. Ajuste assim:

- **Nome** (título): o nome do projeto.
- **Status** (tipo status): A fazer, Em andamento, Concluído. As opções pertencem a esses três grupos, e o grupo é o que o Docs usa para saber o que conta como terminado.
- **Responsável** (pessoa).
- **Início** e **Entrega** (data). Com duas propriedades de data, a visão timeline desenha cada projeto como uma barra.

Mantenha a lista curta. Ninguém preenche um banco de projetos com quinze colunas.

## Passo 2: o banco de Tarefas

Em outra página (ou na mesma, abaixo), crie um segundo banco:

- **Tarefa** (título).
- **Status** (status), com as mesmas três opções.
- **Responsável** (pessoa).
- **Prazo** (data).
- **ID** (ID único com prefixo `T`), para poder dizer "olha a T-42" no chat.

O ID único numera as linhas sozinho. Ajuda porque os títulos de tarefas se repetem ("Revisar texto") e os números não.

## Passo 3: a relação

Em Tarefas, adicione uma propriedade do tipo **relação** e escolha o banco de Projetos. Três opções importam:

- **Mostrar em Projetos**: cria a relação de mão dupla. Cada projeto lista suas tarefas sem você preencher nada duas vezes. Ative.
- **Limite**: defina 1 linha. Uma tarefa pertence a um projeto.
- O seletor de linhas busca por nome e também deixa criar um projeto novo na hora, se você percebeu que faltava um.

Agora, ao abrir um projeto, você vê a lista das suas tarefas. Se você mudar a relação de um lado, o outro se atualiza.

## Passo 4: o andamento, com um rollup

Aqui há uma diferença em relação ao Notion que vale conhecer antes de começar. O Notion oferece "calcular porcentagem por grupo" sobre uma propriedade de status. Os rollups do Docs não têm esse cálculo, mas têm média, soma, contagens e porcentagem de caixas marcadas. Com uma fórmula de uma linha você chega ao mesmo resultado.

Em **Tarefas**, adicione uma propriedade do tipo **fórmula** chamada `Concluída`:

```
if(prop("Status") == "Concluído", 1, 0)
```

Vale 1 quando a tarefa está concluída e 0 em qualquer outro caso. Se as opções do seu status têm outros nomes, use o nome exato da opção que significa "terminado".

Em **Projetos**, adicione uma propriedade do tipo **rollup**:

1. Relação: Tarefas.
2. Propriedade: Concluída.
3. Cálculo: média.

A média de uns e zeros é a fração de tarefas terminadas. Um projeto com 10 tarefas e 4 concluídas mostra 0,4. Um projeto sem tarefas fica vazio em vez de mostrar um 0% enganoso, que é o que você quer.

Para saber quantas faltam, um segundo rollup sobre a mesma relação com o cálculo "contar tudo" dá o total, e um sobre `Concluída` com "soma" dá as concluídas. As pendentes são a diferença entre os dois.

Os números dos rollups aparecem como número simples. Ainda não há formato de porcentagem nem barra de progresso nas propriedades numéricas.

## Passo 5: as visões

Cada visão de um banco guarda o seu próprio filtro, ordem e agrupamento. Monte estas:

**Em Projetos**
- *Quadro* agrupado por Status: o que se move esta semana.
- *Timeline* com Início e Entrega: o que se sobrepõe. Arraste as barras para mudar as datas.

**Em Tarefas**
- *Minhas tarefas*: tabela filtrada com Responsável igual a você e Status diferente de Concluído, ordenada por prazo.
- *Quadro*: as tarefas em colunas por status.
- *Calendário* por prazo, para ver os dias carregados.

Uma visão vinculada de Tarefas dentro da página de cada projeto, filtrada para aquele projeto, dá a cada um o seu próprio quadro.

## Passo 6: que se mantenha sozinho

Duas automações de banco evitam trabalho manual:

- Quando uma tarefa muda para Concluído, avisar o responsável do projeto.
- Quando uma tarefa é adicionada, enviar um webhook para o seu chat ou para um [Flow](/pt/blog/webhooks-entrantes-en-flow).

As automações de banco disparam ao adicionar uma linha ou mudar uma propriedade. Ainda não há gatilhos recorrentes nem ações diretas de e-mail ou Slack. Para isso você usa o Flow, que recebe os eventos do banco.

## Quando isso não basta

Se você precisa de ciclos, estimativas, atribuição por equipe e notificações por issue, já está no território de um tracker de issues, e para isso existe o Track. Um banco do Docs funciona bem quando as tarefas vivem junto dos documentos do projeto: o briefing, as notas de reunião, as decisões. Se você já faz [notas de reunião que terminam em tarefas](/pt/blog/notas-de-reunion-que-terminan-en-tareas), o banco de Tarefas é o lugar natural onde elas caem.

## O que muda em relação ao Notion

- **Dados na sua infraestrutura.** Com self-host, os dois bancos vivem no seu SQLite ou no seu Turso. Você pode exportá-los para CSV por visão ou completos.
- **Sem cobrança por assento.** O plano Cloud cobra por uso, não por pessoa, então adicionar um colaborador externo ao banco não muda a fatura.
- **Menos cálculos de rollup.** Falta a porcentagem por grupo, e os números não têm formato de porcentagem.
- **Importação.** Se você já tem esses bancos no Notion, o importador do Docs mantém as relações entre bancos exportados em Markdown e CSV.

O limite por banco é de 2000 linhas e 40 propriedades. Para uma equipe pequena, isso cobre anos de tarefas.

## Modelo resumido

| Banco | Propriedade | Tipo |
|---|---|---|
| Projetos | Nome, Status, Responsável, Início, Entrega | título, status, pessoa, data |
| Projetos | Andamento | rollup (Tarefas, Concluída, média) |
| Tarefas | Tarefa, Status, Responsável, Prazo, ID | título, status, pessoa, data, ID único |
| Tarefas | Projeto | relação, mão dupla, limite 1 |
| Tarefas | Concluída | fórmula `if(prop("Status") == "Concluído", 1, 0)` |

Monte uma vez com um projeto real, não com dados de exemplo. Se depois de duas semanas a equipe atualiza sem ninguém pedir, o modelo funciona. Se não, a causa mais provável é ter propriedades demais.
