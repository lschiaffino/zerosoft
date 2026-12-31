---
title: "Diagrama de arquitetura de software: modelo Mermaid no Board"
description: "Como desenhar a arquitetura do seu sistema em três camadas, com um modelo de Mermaid que vira formas editáveis no Board, e como mantê-la em dia sem que apodreça."
date: "2026-12-31"
author: "zerosoft"
tags: ["board", "excalidraw", "guia"]
---

O Excalidraw+ tem uma [página de casos de uso sobre diagramas de arquitetura de software](https://plus.excalidraw.com/use-cases/software-architecture-diagram) que explica o que é uma arquitetura e quais erros evitar, como projetar algo mais complexo que o necessário. É uma boa introdução. O que costuma faltar numa equipe pequena é outra coisa: um diagrama que alguém desenhou uma vez, ninguém atualizou e hoje está errado.

Este guia é para desenhar a arquitetura do seu sistema no Board, o quadro branco da zerosoft, e manter o diagrama verdadeiro seis meses depois. Tudo isso dá para fazer com os dados do seu próprio sistema, num único arquivo de quadro que é seu.

## Três diagramas em vez de um

O erro mais comum é colocar tudo numa tela só: serviços, bancos, filas, usuários e os detalhes de cada endpoint. Fica ilegível e ninguém mexe. Separe em três camadas, cada uma em seu próprio frame do mesmo quadro:

1. **Contexto.** Seu sistema como uma caixa só, com as pessoas que o usam e os sistemas externos com que ele conversa (o provedor de pagamentos, o serviço de e-mail, o login). No máximo dez elementos.
2. **Componentes.** O que há dentro dessa caixa: o site, a API, o worker de tarefas, o banco de dados, a fila. Cada um com uma linha dizendo qual é a tecnologia.
3. **Um fluxo crítico.** O caminho de uma única operação que importa, por exemplo "um cliente paga e recebe a fatura", passo a passo.

Quem entra na equipe olha o primeiro. Quem depura um incidente olha o terceiro. O do meio é o que se discute nas revisões de design.

## Montar a camada de componentes com Mermaid

Desenhar caixas com o mouse é lento. Escrevê-las é rápido. O Board converte Mermaid em formas editáveis: no menu de ferramentas abra **Mermaid para diagrama**, cole o texto, veja a **Prévia** e clique em **Inserir**. Fluxogramas, diagramas de sequência e de classes viram formas que você move e edita. Os outros tipos de Mermaid entram como imagem, então para arquitetura vale ficar com fluxogramas.

Um modelo para um app web típico:

```
flowchart LR
  user[Cliente] --> web[Site Next.js]
  web --> api[API]
  api --> db[(Banco de dados)]
  api --> queue[Fila de tarefas]
  queue --> worker[Worker]
  worker --> mail[Provedor de e-mail]
  api --> pay[Provedor de pagamentos]
```

Regras para um resultado legível:

- **Uma seta, um verbo.** Ponha texto na seta: `api -->|lê e escreve| db`. Uma seta sem rótulo obriga a adivinhar.
- **Sentido de leitura fixo.** `LR` (esquerda para direita) para fluxos de dados, `TD` (de cima para baixo) para camadas.
- **Nomes curtos e reais.** Os mesmos que você usa no código e no canal da equipe. Se no repositório se chama `billing-worker`, no diagrama também.
- **No máximo doze caixas por diagrama.** Passou disso, divida em dois.

Depois de inserir, o diagrama é um conjunto de formas comuns. As setas ficam presas às formas e acompanham a caixa quando você a move, então reorganizar é arrastar.

## Se preferir descrever, deixe a IA desenhar

O Board também tem **Texto para diagrama**: você descreve o sistema em linguagem normal e a IA escreve o Mermaid e o converte em formas editáveis. Funciona melhor com fluxogramas, sequências e diagramas de classes. Precisa de um provedor de IA configurado (na zerosoft Cloud a IA é cobrada por tokens, ao custo do provedor vezes 1,2; no self-host você usa sua própria chave).

Um pedido de exemplo: "O cliente entra pelo site, o site chama uma API, a API grava no Postgres e manda uma tarefa para uma fila, um worker envia o e-mail de confirmação". Trate a saída como rascunho: revise nomes e direção das setas, porque a IA não conhece seu sistema, só o que você escreveu.

## O fluxo crítico como diagrama de sequência

Para a terceira camada, um diagrama de sequência conta melhor a ordem no tempo:

```
sequenceDiagram
  participant C as Cliente
  participant W as Site
  participant A as API
  participant P as Pagamentos
  C->>W: confirma o pedido
  W->>A: POST /orders
  A->>P: cria a cobrança
  P-->>A: cobrança aprovada
  A-->>W: pedido criado
  W-->>C: mostra a fatura
```

Cole com a mesma ferramenta. Acrescente ao lado, num post-it, o que acontece quando a cobrança falha: é aí que o diagrama mostra seu valor.

## Deixar organizado

Um diagrama se entende mais rápido com um pouco de estrutura:

- **Um frame por camada**, com título ("1. Contexto", "2. Componentes", "3. Fluxo de pagamento"). Os frames são lidos em ordem e podem ser apresentados em tela cheia.
- **Cores com significado.** Uma para o que escrevemos, outra para o externo, outra para os dados. Escreva a legenda num canto.
- **Uma nota de data e responsável.** Um texto pequeno: "Revisado em 2026-12-31, responsável: Lucía". É a primeira coisa que se olha para decidir se confia.
- **Bloquear o que não se move.** Com Cmd+Shift+L ou clique direito você bloqueia títulos e molduras para não arrastá-los sem querer.

## Mantê-lo vivo

Um diagrama de arquitetura apodrece quando atualizá-lo é uma tarefa à parte. Três hábitos baratos:

1. **Que a revisão do diagrama faça parte da revisão da mudança.** Se um pull request adiciona um serviço, a descrição diz "diagrama atualizado" com o link do quadro.
2. **Colocá-lo onde se lê.** Numa página do Docs, o bloco `/board` mostra a miniatura do quadro com um link para abri-lo, e a miniatura se atualiza sozinha enquanto a página está aberta. O README interno e o diagrama ficam no mesmo lugar.
3. **Usar o histórico.** O Board guarda um snapshot por hora (até 200 por quadro) e restaura como cópia, então se alguém estragar o diagrama você volta a uma versão anterior sem perder a atual.

Para compartilhar com alguém de fora, como um auditor ou um fornecedor, ative o link somente leitura e envie. Quem abre vê o quadro inteiro sem poder editar, e você desliga quando acabar. Se precisar de um arquivo, exporte PNG ou SVG do quadro todo ou de um só frame, ou os frames em PDF.

## Para equipes que usam agentes

Se você trabalha com um agente de código, o Board tem API REST e servidor MCP. Com a ferramenta `add_diagram`, um agente pode adicionar formas e setas entre elas a um quadro existente, e as mudanças aparecem ao vivo. Você pode pedir que, ao terminar uma tarefa que cria um serviço, ele o acrescente ao diagrama de componentes. Revise o resultado: o agente desenha o que acha que fez, não necessariamente o que foi para produção.

## O que ainda não faz

- O Board não gera o diagrama a partir do seu código nem da sua infraestrutura. Alguém o escreve ou o descreve.
- As ferramentas mais novas de 2026 do editor do Excalidraw+ ainda não estão na versão do editor que usamos.
- Mermaid que não seja fluxograma, sequência ou classes entra como imagem e não é editável.

## Quanto custa

No seu servidor, o Board custa $0 e os quadros ficam no seu banco de dados. Na zerosoft Cloud os assentos não são cobrados: você paga por uso. A IA do Texto para diagrama é cobrada por tokens. Se você vem do Excalidraw, seus arquivos são importados: veja [como migrar do Excalidraw para o Board](/blog/migrar-de-excalidraw-a-board) e a [comparação com o Excalidraw+](/compare/zerosoft-vs-excalidraw-plus).

Se quiser transformar o diagrama em tarefas, o quadro se conecta ao Track: cada post-it vira uma issue, como contamos na [matriz de impacto e esforço](/blog/matriz-impacto-esfuerzo-en-board).

## Lista curta

- Três diagramas: contexto, componentes e um fluxo crítico, um por frame.
- Mermaid para escrevê-los rápido, Inserir e editar como formas.
- No máximo doze caixas, setas com verbo, nomes iguais aos do código.
- Data e responsável em cada diagrama.
- Embutido no Docs, com histórico por hora para voltar atrás.
