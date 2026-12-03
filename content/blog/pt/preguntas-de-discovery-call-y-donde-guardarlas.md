---
title: "Perguntas de discovery call e onde guardar as respostas"
description: "Nove perguntas para uma primeira ligação de vendas, uma nota modelo e como transformar as respostas em campos, tarefas e etapas dentro do zerosoft CRM."
date: "2026-12-03"
author: "zerosoft"
tags: ["crm", "vendas", "playbook"]
---

Uma discovery call é a primeira conversa séria com alguém que pode comprar de você. Dura 20 ou 30 minutos e tem uma única missão: decidir se vale a pena continuar. Quando vai bem, você entende o problema dele e ele percebe que você entendeu. Quando vai mal, sobram três frases soltas num caderno e um "te escrevo semana que vem" que ninguém cumpre.

A HubSpot publica um [guia de perguntas para discovery calls](https://blog.hubspot.com/sales/discovery-call-questions) com uma lista longa e um modelo. Nossa abordagem é outra: poucas perguntas e um lugar concreto do CRM para cada resposta. Uma pergunta cuja resposta não vira campo, nota ou tarefa se perde antes de sexta.

## Antes da ligação: cinco minutos de preparo

- Abra a ficha do contato e leia a timeline de cima a baixo. Se veio por um formulário, veja o que respondeu. Se reservou pelo Cal, veja o que escreveu nas perguntas da reserva.
- Escreva em uma linha a sua hipótese ("equipe de 8 pessoas, hoje em planilhas"). A ligação serve para confirmá-la ou descartá-la.
- Crie a nota da ligação antes de começar, com o modelo abaixo colado. Durante a conversa você só preenche.

## As nove perguntas

Estão em quatro blocos. Cabem em 25 minutos se você deixar o outro falar.

**Situação atual**

1. Como vocês resolvem isso hoje? Peça que contem o último caso real, não o processo ideal.
2. Quem participa, e quem fica sabendo como terminou?

**Problema**

3. O que aconteceu na última vez que deu errado? Data, consequência, quem teve de consertar.
4. Quanto tempo ou dinheiro isso custa por mês? Se não houver número, peça uma estimativa e registre como estimativa.

**Decisão**

5. O que mudou para conversarmos agora e não há seis meses?
6. Quem mais precisa dizer sim? O que essa pessoa valoriza?
7. O que vocês já tentaram e por que não ficou?

**Próximo passo**

8. O que um piloto de duas semanas precisaria mostrar para vocês continuarem?
9. Quando querem ter isso funcionando, e o que acontece se não chegarem a tempo?

A pergunta 3 é a mais valiosa e a mais pulada. Um problema com data e consequência é real. Um problema descrito em abstrato quase nunca termina em compra.

## A nota modelo

Cole isto numa nota da timeline antes de cada ligação e preencha ao vivo:

```
Hipótese prévia:
Situação hoje:
Último caso que deu errado (data e consequência):
Custo estimado por mês (estimativa ou dado):
Por que agora:
Outros que decidem (nome e o que valorizam):
O que já tentaram:
Critério de sucesso do piloto:
Data-alvo e o que acontece se não chegarem:
Próximo passo combinado (quem, o quê, quando):
```

No zerosoft CRM a timeline de cada contato, empresa e negócio tem uma aba de notas, e você pode fixar uma no topo. Fixe a nota da discovery para ser a primeira coisa que quem assumir a conta vai ler.

## Onde vai cada resposta

Esta é a parte que a maioria dos guias deixa de fora. Uma nota longa é lida uma vez. Um campo pode ser filtrado, ordenado e usado num relatório.

| Resposta | Onde fica no zerosoft CRM |
|---|---|
| Custo estimado por mês | Campo personalizado numérico no negócio |
| Data-alvo | Data de fechamento do negócio |
| Por que agora | Campo personalizado do tipo select no negócio (troca de equipe, auditoria, ferramenta vencendo, outro) |
| Outros que decidem | Contatos associados ao negócio, com o rótulo da relação (por exemplo "decision maker" ou "champion") |
| O que já tentaram | Nota na timeline |
| Critério de sucesso do piloto | Nota fixada no negócio |
| Próximo passo combinado | Tarefa com data e responsável |

Os campos personalizados são criados em Configurações, por objeto: texto, número, data, select, seleção múltipla, sim/não e outros. Crie um só se alguma decisão depender dele. Para uma discovery bastam dois: "Custo mensal estimado" e "Por que agora".

## Depois da ligação: dez minutos que valem mais que a ligação

1. **Preencha os campos** do negócio com o que o comprador disse. Se ele não disse, deixe o campo vazio. Vazio também é informação.
2. **Associe as outras pessoas que decidem.** Se mencionaram a diretora financeira e ela não está no CRM, crie-a como contato e associe ao negócio com o rótulo dela.
3. **Crie a tarefa do próximo passo** com data. É a regra de [higiene do pipeline](/blog/higiene-del-pipeline) que mais trabalho faz: um negócio aberto sem próxima tarefa é uma esperança com valor.
4. **Mude a etapa só se algo verificável aconteceu.** "Qualificado" significa que há um problema com custo, alguém que decide e uma data. Se faltar um dos três, o negócio fica onde estava.
5. **Envie o resumo por email** em até duas horas, pela timeline, com um modelo. Três linhas: o que você entendeu, o que combinaram, a data do próximo passo. Se o comprador corrigir algo, melhor agora.

Para o acompanhamento, uma [sequência](/blog/secuencias-de-seguimiento-que-se-cortan-solas) pode lembrar o comprador sem que você precise se lembrar. Ela para sozinha se ele responder ou reservar uma reunião. Enviar como você depende de ter o Gmail conectado.

## Quando desqualificar

Uma boa discovery também pode terminar com "isto não é para vocês". Desqualifique quando:

- não há problema com data nem consequência (pergunta 3),
- ninguém com poder de decisão vai entrar na conversa (pergunta 6),
- o custo do problema é menor que o do seu produto.

Feche o negócio como perdido e escolha o motivo ("Sem orçamento", "Momento" ou outro). Esses motivos alimentam o gráfico de perdas dos relatórios. Se em três meses metade disser "Momento", o problema está em como você qualifica antes da ligação.

## O que ainda não faz

- Não há campos obrigatórios: você não consegue impedir que um negócio seja criado sem "Custo mensal estimado". A saída é uma visualização filtrada pelo campo vazio, revisada na reunião semanal.
- Não há uma nota modelo que carregue sozinha. A do bloco acima é colada à mão, ou guardada num documento do Docs de onde você copia.

## Para levar

Nove perguntas, uma nota, dois campos e uma tarefa com data. Se isso ficar preenchido depois de cada discovery, em três semanas você tem dados para saber que tipo de comprador fecha e que tipo só conversa. Nenhuma lista de perguntas dá isso sozinha.
