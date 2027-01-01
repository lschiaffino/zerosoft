---
title: "Um painel de métricas que seu time realmente abre, no Analytics"
description: "Como montar um painel de BI pequeno e útil no Analytics: uma pergunta por cartão, filtros conectados, dados de CRM, Track e Books e como compartilhar."
date: "2027-01-01"
author: "zerosoft"
tags: ["analytics", "metabase", "guia"]
---

A maioria dos painéis nasce com entusiasmo e morre em dois meses. Têm 25 gráficos, ninguém sabe que decisão cada um apoia e o que importa fica escondido lá embaixo. O Metabase tem um [guia de boas práticas para painéis](https://www.metabase.com/learn/metabase-basics/querying-and-dashboards/dashboards/bi-dashboard-best-practices) que insiste nas mesmas ideias: poucas perguntas, filtros claros e dividir quando encher. Aqui vamos montar um de ponta a ponta no Analytics, com os dados que seu workspace já tem.

## Comece pela decisão, não pelos dados

Antes de abrir qualquer coisa, escreva numa linha que decisão o painel apoia. Três exemplos para um time pequeno:

- **Segunda de vendas:** onde os negócios abertos travam e quanto dinheiro há em cada etapa?
- **Cobranças:** quem nos deve mais e há quanto tempo?
- **Ritmo de produto:** quantos issues há por status e quantos foram criados esta semana?

Se você não consegue escrever a linha, o painel ainda não tem dono. Um painel por decisão, com quatro a oito cartões, lê-se em um minuto. Se precisar de mais, monte outro painel.

## Que dados você usa sem conectar nada

O Analytics lê as tabelas do seu próprio workspace: contatos, empresas e negócios do CRM, projetos e issues do Track, faturas do Books e chats e mensagens do Lines. São só leitura e cada pessoa vê o que já podia ver em cada app. Você também pode conectar um banco PostgreSQL e, ainda sem teste contra um servidor real, um MySQL. O Metabase precisa de um banco conectado antes de você poder perguntar qualquer coisa.

No resto do post usamos só tabelas do workspace: `deals`, `invoices` e `issues`.

## Passo 1: uma pergunta por cartão

Entre no Analytics e escolha **Nova pergunta**. O construtor cobre o simples: tabela, filtros, métricas, agrupar por períodos de data, ordem, limite e uniões. Se precisar de mais controle, **Nova consulta SQL** abre um editor com autocompletar de tabelas e colunas, e roda com Cmd+Enter.

Três perguntas para começar:

**Negócios abertos por etapa** (para a segunda de vendas):

```sql
SELECT stage, COUNT(*) AS deals, SUM(amount) AS valor
FROM deals
WHERE status = 'open'
GROUP BY stage
ORDER BY valor DESC
```

**O que nos devem, por cliente** (com uma variável de data opcional):

```sql
SELECT customer, SUM(balance) AS pendente
FROM invoices
WHERE type = 'invoice' AND balance > 0
  [[AND issue_date >= {{desde}}]]
GROUP BY customer
ORDER BY pendente DESC
LIMIT 10
```

**Issues por status:**

```sql
SELECT status, COUNT(*) AS issues
FROM issues
GROUP BY status
```

Os colchetes duplos marcam uma cláusula opcional: se a variável `desde` estiver vazia, essa linha desaparece. Ao criar a variável, escolha o tipo (texto, número ou data) e, se quiser, um valor padrão. Uma limitação: as variáveis são simples, e os filtros de campo ligados a uma coluna, como no Metabase, ainda não existem.

Em **Visualização**, deixe Automático e mude só se precisar. Há tabela, número, linha, barras, área, pizza, funil e progresso (um número contra uma meta). Negócios por etapa ficam bem como funil ou barras; o total que nos devem, como número.

Salve cada pergunta com um nome que diga a resposta, não a tabela: "Negócios abertos por etapa" e não "Consulta 3".

## Passo 2: monte o painel

Escolha **Novo painel**, dê um nome e entre em **Editar**. Dali:

1. **Adicionar pergunta** para cada cartão salvo.
2. **Adicionar texto** para um cartão em Markdown no topo: a decisão que o painel apoia, para quem serve e com que frequência é revisado. É a primeira coisa que alguém de fora lê.
3. Reordene com **Mover antes** e **Mover depois**, e mude o tamanho com **Mais largo**, **Mais estreito**, **Mais alto** e **Mais baixo**. Números grandes em cima, detalhe embaixo.

A ordem muda com botões, não arrastando, e os painéis ainda não têm abas. Se o painel crescer, a saída é a mesma que o Metabase recomenda: dividir em dois.

## Passo 3: filtros que realmente filtram

Com **Adicionar filtro** você escolhe um tipo (texto, número ou período de datas). Depois precisa conectá-lo a cada cartão: a uma variável do SQL ou a uma coluna do construtor. Um cartão sem conexão aparece marcado como **Não conectado**, então é fácil ver o que ficou de fora.

No painel de cobranças, um filtro de data ligado à variável `desde` do cartão de dívidas basta. No de vendas, um filtro de texto sobre a coluna `source` do construtor mostra qual canal traz negócios maiores.

Uma dica: poucos filtros, e só os que alguém usaria numa reunião. Cada filtro extra é uma pergunta que o painel deixa de responder num relance.

## Passo 4: cuide do tempo de resposta

Painel lento não é aberto. Alguns números reais do Analytics:

- Os resultados ficam em cache por 5 minutos por pessoa e consulta. Na pergunta você verá **Do cache** quando isso acontecer.
- Cada consulta devolve até 2.000 linhas na tela. Para baixar mais, **Baixar** dá CSV, Excel ou JSON até 20.000 linhas.
- As consultas a bancos externos rodam numa transação só de leitura com limite de tempo. Se passar, o erro pede para adicionar filtros ou um limite.

Com **Atualização automática** o painel recalcula a cada alguns minutos ou a cada hora, e **Tela cheia** o deixa pronto para uma tela de escritório.

## Passo 5: compartilhe

Três caminhos, do mais fechado ao mais aberto:

- **Dentro do workspace:** quem tem acesso ao Analytics vê o painel, e cada cartão respeita as permissões dos apps de origem.
- **Por email:** uma assinatura diária ou semanal numa hora local, para pessoas do workspace. Esta parte foi testada com um envio de email simulado e não tem anexos, então teste com seu próprio email antes de confiar a segunda de manhã a ela.
- **Link público:** em **Compartilhar**, um admin cria um link. O resultado é calculado com as permissões do admin que o criou e quem abre nunca vê a consulta. O link completo aparece uma única vez, e cada painel aceita até 5 links ativos. **Desligar** desativa um. Também há código para incorporar num iframe.

O que ainda não existe: alertas quando uma métrica passa uma meta, drill-through ao clicar num gráfico, filtros cruzados entre cartões e incorporação assinada com JWT. Se isso for central para você, o Metabase tem hoje. O que o Analytics resolve é ter o painel sobre seus próprios dados de CRM, Track e Books sem montar antes um warehouse. Mais na [página do Analytics](/products/analytics) e em [zerosoft contra Metabase](/compare/zerosoft-vs-metabase).

## Quando revisar

Dê ao painel uma data de revisão; uma vez por mês basta. A cada revisão, apague os cartões que ninguém olhou e pergunte se a decisão da primeira linha continua a mesma. Um painel pequeno e bom vale mais que um completo que ninguém abre. Para uma rotina semanal complementar, veja a [revisão semanal do CRM](/blog/revision-semanal-del-crm).

## Preço

Self-host: $0, e o core AGPLv3 tem todas as funções. O zerosoft Cloud tem plano grátis e depois você paga por uso, sem cobrar assentos. As perguntas em linguagem natural usam IA, cobrada por tokens ao custo do provedor vezes 1,2.
