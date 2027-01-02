---
title: "Cycle time por equipe: como medir e ver a tendência no Track"
description: "O que o cycle time mede, como ver a mediana de cada equipe semana a semana no Track, como ler o percentil 90 e a dispersão, e seus limites."
date: "2027-01-02"
author: "zerosoft"
tags: ["track", "guia", "métricas"]
---

O cycle time é quanto tempo um issue leva desde que alguém começa a trabalhar nele até ficar concluído. Um número solto diz pouco. O que ajuda é vê-lo por equipe e semana a semana, para saber se o trabalho anda melhor ou pior que no mês passado e onde ele trava.

Este guia explica como o [Track](/products/track) calcula o cycle time, como montar a tendência de cada equipe e como ler o gráfico sem tirar conclusões demais.

## O que o Track conta como cycle time

- **Cycle time**: da primeira passagem do issue para um status da categoria *Em andamento* até o último fechamento como *Concluído*. Vem do log de atividade do issue, então ninguém precisa preencher datas à mão.
- **Lead time**: da criação do issue até a conclusão. Inclui o tempo que ele esperou no backlog.

Três coisas ficam de fora, e vale saber antes de olhar um gráfico:

1. Um issue que foi direto de *A fazer* para *Concluído*, sem passar por *Em andamento*, não tem cycle time (o lead time ele tem).
2. Os cancelados não contam, e os issues em triagem também não.
3. Os arquivados ficam de fora, a menos que você marque **Incluir arquivados**.

## Passo 1: status que contam a verdade

O número vale o que valem seus status. Se a equipe move os issues para *Em andamento* só quando já estão quase prontos, o cycle time vai parecer ótimo e não vai dizer nada.

Nas configurações de status de cada projeto, confira a categoria de cada status. Um status **Em revisão** na categoria *Em andamento* faz a revisão contar dentro do cycle time, que é quase sempre o que você quer: para quem espera a mudança, um PR aguardando review ainda não está pronto. A equipe precisa de uma regra só: começou algo, passa para *Em andamento*.

## Passo 2: a foto rápida em Análises

No Track, **Análises** mostra **Tempo de ciclo (mediana)** e **Tempo total (mediana)** do período escolhido (30 dias por padrão), comparados com o período anterior. Embaixo, a tabela **Por equipe** traz a mediana de cada equipe junto com os issues criados, concluídos e abertos.

Isso responde à pergunta de toda segunda-feira: alguma equipe se afastou muito do número de sempre? Para ver como ele se moveu semana a semana, você precisa do Insights.

## Passo 3: a tendência semanal no Insights

Abra **Insights** no Track e escolha:

- **Medida**: *Cycle time*.
- **Eixo**: *Concluído (semana)*. Cada barra é a mediana em dias dos issues concluídos naquela semana (a semana começa na segunda).
- **Equipe**: a equipe que você quer ver.

Ao lado das barras aparece um gráfico de dispersão com um ponto por issue, na data em que foi concluído, com a mediana como linha. Clicar em um ponto abre o issue. A tabela mostra, para cada semana, a quantidade de issues, a **Média em dias** e o **Percentil 90**.

Para comparar equipes entre si em um só gráfico, troque o eixo para *Equipe*: uma barra por equipe com a mediana do período.

## Passo 4: um dashboard com um gráfico por equipe

As medidas de tempo não são segmentadas, então não existe um gráfico com uma linha por equipe ao longo das semanas. O jeito de ter isso à mão é um dashboard:

1. No Insights, monte o gráfico do passo 3 e clique em **Adicionar ao dashboard**. Escolha um dashboard existente ou crie um novo. Com visibilidade *Workspace* a equipe toda vê; com *Pessoal*, só você.
2. Se quiser todas as equipes na mesma tela, repita com o filtro de cada equipe: um widget por equipe, lado a lado.
3. Se preferir um gráfico só que troca de equipe, salve o widget **sem** filtro de equipe e use o seletor de equipe em **Filtros do dashboard**. Os filtros do dashboard e os do widget se combinam: um widget filtrado por uma equipe em um dashboard filtrado por outra dá um gráfico vazio.

**Exportar CSV** baixa a mesma tabela (período, mediana, quantidade, média e percentil 90) para uma planilha.

## Como ler os números

- **Olhe a mediana, não a média.** Um issue que ficou aberto dois meses infla a média da semana inteira. A mediana diz quanto tempo leva um issue típico.
- **O percentil 90 é a cauda.** Se a mediana fica parada e o p90 sobe, a maior parte do trabalho anda bem, mas cada vez mais coisas travam. Procure esses issues no gráfico de dispersão: são os pontos de cima. Abra alguns e leia a atividade. Costumam ser issues grandes demais, bloqueados por outra equipe ou esperando review.
- **Semanas com poucos issues enganam.** Com três issues concluídos, um só move a mediana. Se a equipe fecha pouco, use *Concluído (mês)*.
- **Cruze com o lead time.** Se o lead time sobe e o cycle time não, o trabalho demora a começar: o backlog cresce mais rápido do que a equipe consegue pegar. Aí o problema é de prioridade, não de execução.
- **Não compare pessoas.** Equipes com trabalhos diferentes (infraestrutura e produto, por exemplo) têm cycle times diferentes por natureza. O sinal útil é a tendência de cada equipe contra ela mesma.

## O que ainda não faz

- As medidas de tempo não são segmentadas: nada de barras empilhadas por equipe ou prioridade dentro do cycle time.
- Os filtros **Criado desde** e **Criado até** usam a data de criação, não a de conclusão. Para recortar pela conclusão, use o eixo *Concluído (semana)* e olhe só as semanas que interessam.
- Cada consulta pega até 5.000 issues (os criados mais recentemente) e o gráfico de dispersão mostra os últimos 1.000.
- Não há diagrama de fluxo cumulativo. Para o andamento de um ciclo existe o burn-up, na aba **Progresso** do ciclo e como eixo *Burn-up* no Insights, com quantidade ou esforço.

Se você vem do Linear, o Insights é montado do mesmo jeito (medida, eixo e segmento). Como fazer a mudança está no [guia para migrar do Linear para o Track](/blog/migrar-de-linear-a-track), e a comparação completa, em [zerosoft vs Linear](/compare/zerosoft-vs-linear).

## Quanto custa

Self-host: $0, com o código sob AGPLv3 e todas as funções. A zerosoft Cloud tem um plano grátis para começar e depois cobra por uso. Os assentos não são cobrados, então incluir mais uma equipe nos dashboards não muda a fatura.
