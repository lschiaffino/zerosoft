---
title: "Método Cornell no Notes: um modelo de três zonas para aulas e reuniões"
description: "Como montar notas Cornell (pistas, anotações e resumo) no Notes, salvá-las como modelo, revisá-las com lembretes e encontrá-las com operadores de busca."
date: "2026-12-25"
author: "zerosoft"
tags: ["notes", "evernote", "guia"]
---

O método Cornell divide cada página em três zonas: uma coluna estreita de pistas, uma coluna larga de anotações e um resumo no rodapé. O Evernote o explica em seu [guia para anotar](https://evernote.com/guides/take-notes) e oferece um modelo para copiar. A ideia serve para mais que estudar: também funciona em reuniões longas, ligações com clientes e leituras técnicas.

Este post mostra como montá-lo no Notes, o app de notas da zerosoft, com um modelo próprio, uma revisão agendada e uma busca que ajuda a estudar. No final há a lista do que o Notes ainda não faz.

## Por que funciona

O método não trata de anotar mais. Trata de voltar às suas notas duas vezes: uma ao escrever as pistas e outra ao resumir. Isso muda três coisas:

1. **Você anota sem organizar.** Durante a aula ou a reunião, usa só a coluna larga.
2. **As pistas são perguntas.** Ao terminar, escreve ao lado uma pergunta para cada bloco de anotações. Escrevê-la obriga a reler.
3. **O resumo se escreve sem olhar.** Três frases suas no rodapé. Se não consegue escrevê-las, você sabe o que não entendeu.

## O modelo, passo a passo

Basta uma nota com estrutura fixa. No Notes:

1. Crie uma nota nova e dê o título `Cornell: tema, data`.
2. Insira uma tabela de duas colunas e uma linha. Escreva `Pistas` na célula da esquerda e `Anotações` na da direita.
3. Abaixo da tabela, adicione um título `Resumo` e uma linha vazia.
4. Abaixo do resumo, adicione um título `Para revisar` com uma lista de tarefas com uma caixa: `Reler e responder as pistas sem olhar as anotações`.
5. Salve como modelo com "Salvar como modelo", no menu de mais ações da nota. O Notes traz nove modelos de fábrica e permite salvar até 100 próprios. O seu aparece na galeria e também abre pelo Cmd+K.

Na próxima vez, abra a galeria, escolha `Cornell` e comece a escrever na coluna da direita. Quatro elementos, nenhuma decisão de formatação.

Uma variante para reuniões: troque `Pistas` por `Perguntas` e o resumo por `Decisões`. Para o que vem depois, leia [notas de reunião que viram tarefas](/blog/notas-de-reunion-que-terminan-en-tareas).

## Um exemplo completo

Uma aula de estatística, nota `Cornell: regressão linear, 2026-12-14`:

| Pistas | Anotações |
|---|---|
| O que a reta minimiza? | Mínimos quadrados: a soma dos quadrados dos resíduos. Resíduo = valor real menos valor previsto. |
| O que diz o R²? | Que proporção da variação o modelo explica. Vai de 0 a 1. Não prova causalidade. |
| Quando desconfiar? | Quando os resíduos mostram um padrão (curva, leque) ou poucos pontos distantes puxam a reta. |

**Resumo.** A regressão linear ajusta uma reta que reduz o erro quadrático total. O R² mede quanto ela explica, mas não diz se a relação é causal. Resíduos com forma indicam que o modelo está errado.

Repare no tamanho: três pistas para uma hora de aula é pouco, e tudo bem. Se uma aula rende quinze pistas, seus blocos estão pequenos demais.

## A revisão: onde o método rende

Notas Cornell sem revisão são só um modelo bonito. O que dá valor é o intervalo. Um calendário simples:

- **No mesmo dia:** complete as pistas e o resumo.
- **Dois dias depois:** cubra a coluna de anotações e responda as pistas em voz alta.
- **Uma semana depois:** releia apenas o resumo.

No Notes, cada nota aceita um lembrete com data e hora, entregue no app e por e-mail, com atalhos de horário. É um por nota, então agende a próxima revisão e, quando a fizer, marque de novo para a data seguinte. É um passo manual. O Notes não calcula intervalos de repetição espaçada.

## Encontrar o que você estudou

Notas Cornell se acumulam rápido. Três hábitos para continuarem acháveis:

- **Título com tema e data**, como no exemplo. A busca dá mais peso ao título que ao corpo.
- **Uma etiqueta por matéria ou cliente**, em minúsculas: `estatistica`, `acme`. O Notes unifica maiúsculas e troca espaços por hifens.
- **Uma busca salva.** Os operadores de busca incluem `tag:`, `notebook:`, `intitle:`, `created:` e `updated:`. Digite `intitle:cornell tag:estatistica` e salve: ela fica na barra lateral e também aparece no Cmd+K. Com `updated:week-2` você vê o que mexeu nas últimas duas semanas, útil na noite antes de uma prova.

Para conectar temas, ligue notas: digite `[[` e escolha a outra nota. A nota ligada mostra de onde foi ligada, então um conceito como "mínimos quadrados" reúne todas as aulas em que apareceu.

## Se você estuda com outras pessoas

As notas do Notes são pessoais. Você pode compartilhar uma com outra pessoa do workspace ou com um link público somente leitura que corta quando quiser. Se cada integrante faz sua nota Cornell da mesma aula e as compartilha, comparar as pistas é um bom exercício de grupo.

## Vindo do Evernote

Se você já tem notas no Evernote, o Notes importa arquivos ENEX, então dá para trazer seus cadernos e testar o modelo com material que você já conhece. O roteiro completo está em [migrar do Evernote para o Notes](/blog/migrar-de-evernote-a-notes). E se você hospeda por conta própria, as notas ficam no seu banco de dados, não no servidor de outra empresa.

## O que o Notes ainda não faz

- **Não há modelo Cornell de fábrica.** Você o monta uma vez, como acima.
- **Não há colunas livres.** A estrutura de duas zonas se monta com uma tabela.
- **As revisões são manuais.** Um lembrete por nota, sem algoritmo de repetição espaçada.
- **Não há coedição ao vivo.** Compartilhar serve para ler ou para revezar.

## Resumo para levar

- Três zonas: pistas, anotações e resumo.
- Anote na coluna larga, escreva as pistas no fim, resuma sem olhar.
- Salve a estrutura como modelo e abra pelo Cmd+K.
- Revise depois de dois dias e de uma semana, com um lembrete a cada vez.
- Título com tema e data, uma etiqueta por matéria, uma busca salva.
