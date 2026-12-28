---
title: "Modelos de notas de reunião com IA: seis para o Voice"
description: "Que seções pedir à IA conforme o tipo de reunião, como criar seus próprios modelos no Voice e como gerar a nota de novo com outro modelo."
date: "2026-12-28"
author: "zerosoft"
tags: ["voice", "granola", "guia"]
---

O Granola publica um [guia de modelos de notas por tipo de reunião](https://www.granola.ai/blog/meeting-note-templates-by-type) para vendas, pesquisa e operações. A ideia central faz sentido: uma reunião de vendas e uma daily não deveriam terminar com a mesma estrutura. Este post pega esse problema e o resolve com o [Voice](/products/voice), o app de ditado e notas de reunião do zerosoft: o que vem de fábrica, como montar modelos próprios e que seções pedir em cada caso.

## Como o Voice usa o modelo

Durante a reunião você escreve notas curtas suas enquanto o Voice transcreve. Ao terminar, escolha um modelo no menu **Modelo** da reunião e clique em **Gerar notas**. A IA junta o que você escreveu, a transcrição e as seções do modelo, e monta a nota em títulos e marcadores aninhados.

Dois detalhes importam:

- Suas linhas ficam em tinta e as que a IA acrescenta aparecem em cinza. Dá para ver de relance o que você disse e o que o modelo completou.
- Cada ponto indica se veio das suas notas ou da transcrição, então você confere um número ou uma data antes de enviar.

A nota é editada no lugar, como um documento: Enter adiciona um marcador e Tab o aninha. Ela se salva sozinha.

## Os seis modelos de fábrica

O Voice inclui seis. Estas são as seções que cada um pede à IA, tiradas do código:

| Modelo | Seções |
|---|---|
| Geral | Visão geral, Discussão, Perguntas em aberto |
| Ligação de vendas | Contexto e dor, Requisitos, Orçamento e preço, Processo de decisão e prazos, Objeções, Próximos passos |
| 1:1 | Conquistas, Bloqueios, Feedback, Crescimento e metas, Acompanhamentos |
| Daily | Feito desde a última vez, No que vou trabalhar, Bloqueios |
| Entrevista | Trajetória, Pontos fortes, Dúvidas, Respostas às perguntas-chave, Recomendação |
| Ligação com cliente | Como usa o produto, Problemas levantados, Pedidos de funções, Percepção geral, Acompanhamentos |

A IA escreve os títulos no idioma da reunião. Se nada na reunião se encaixa em uma seção, ela a pula em vez de inventar conteúdo.

## Quando usar cada um

**Geral** é o ponto de partida para reuniões que não se encaixam em nada. Se você apaga seções toda vez, passe para um modelo mais específico.

**Ligação de vendas** serve para discovery. As seções seguem a ordem em que uma conversa comercial costuma avançar.

**1:1** cobre o que se perde quando as reuniões são semanais: bloqueios que se repetem e metas de crescimento que ninguém retoma. Antes de cada 1:1, o brief prévio do Voice resume o que foi conversado com a mesma pessoa e o que segue pendente, só com as suas reuniões.

**Daily** é a mais curta, de propósito. Três seções bastam para uma reunião de dez minutos.

**Entrevista** organiza a avaliação por candidato e termina em uma recomendação.

**Ligação com cliente** reúne problemas e pedidos de funções num lugar fácil de copiar para o Track ou o CRM.

## Criar seu próprio modelo

Para um tipo de reunião que você repete e que não está na lista (uma retro, uma revisão de fornecedor, um comitê), crie um modelo próprio:

1. Abra os ajustes do Voice, aba **Modelos**.
2. Clique em **Novo modelo**.
3. Dê um nome (até 100 caracteres).
4. Em **Seções ou instruções**, escreva um título por linha, ou instruções com suas palavras (até 4.000 caracteres).
5. **Salvar modelo**.

A partir daí ele aparece no menu Modelo de cada reunião. Você pode ter até 50. Os modelos são pessoais: valem só para o seu usuário, não para todo o workspace. Modelos compartilhados da equipe ainda não existem.

### Exemplo: retro de projeto

```
O que foi bem
O que foi mal
Decisões tomadas
Ações com responsável e data
```

Para ter mais controle, escreva instruções em prosa: "Liste as ações, cada uma com uma pessoa e uma data. Se a data não foi dita, escreva 'sem data'". Essa linha evita ações sem dono, a falha mais comum das notas de reunião (mais sobre isso em [notas de reunião que terminam em tarefas](/blog/notas-de-reunion-que-terminan-en-tareas)).

## Gerar de novo com outro modelo

Se a reunião foi metade comercial e metade de produto, não precisa gravar outra vez. Na reunião, a opção **Gerar de novo com** e o nome do modelo remonta a nota com outra estrutura, a partir da mesma transcrição. Teste dois modelos e fique com o que funcionar.

## O que ainda não faz

- Os modelos próprios não são compartilhados com a equipe.
- Não há uma galeria com dezenas de modelos: são seis de fábrica mais os seus.
- Se a transcrição for ruim, a nota também será. Um modelo organiza o que foi dito, não corrige o que não foi ouvido.

## Preço e dados

No seu servidor, o Voice custa $0 mais o que cobrar o seu provedor de transcrição e de IA. As reuniões e as notas ficam no seu banco de dados. Para uma equipe de dez pessoas, os preços de tabela do Wispr Flow Pro ($12 por usuário por mês no plano anual) e do Granola Business ($14) somam $3.120 por ano (preços verificados em 25 de outubro de 2026). Se preferir não operar nada, o zerosoft Cloud cobra por uso e não por assento.

Para começar: escolha o modelo mais parecido com a sua próxima reunião, escreva três linhas suas enquanto falam e compare com a nota gerada. Essa comparação mostra qual seção sobra e qual falta.
