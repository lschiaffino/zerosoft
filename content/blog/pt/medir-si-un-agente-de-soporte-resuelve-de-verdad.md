---
title: "Como medir se o seu agente de suporte resolve de verdade"
description: "O que conta como resolução quando uma IA responde, quais números olhar além da taxa de resolução e como eles aparecem na aba Análises do Agents, com uma rotina semanal de 20 minutos."
date: "2026-12-29"
author: "zerosoft"
tags: ["agents", "suporte", "metricas"]
---

"Nosso agente resolve 70% das consultas." A frase é ouvida em todo lugar e quase nunca vem com a definição de "resolve". Se o visitante se cansou e fechou a janela, resolveu? Se o agente deu uma resposta errada com toda a segurança e ninguém reclamou, resolveu?

A Intercom, que vende o próprio agente de IA, publicou um [guia de indicadores de suporte](https://www.intercom.com/learning-center/customer-service-kpis) que separa a resolução confirmada da suposta e distingue a participação da IA da resolução. É uma boa base. Aqui levamos isso a uma equipe pequena que tem um agente no site e quer saber, com os dados que já tem, se ele está fazendo seu trabalho. Também contamos o que o Agents mede sozinho e o que não mede.

## Três definições antes de olhar qualquer número

**Participação.** De todas as conversas que chegaram, quantas o agente tocou. Se 90% passam pelo agente mas ele não resolve nada, esses 90% só dizem que o widget está bem posicionado.

**Resolução suposta.** O agente respondeu e ninguém interveio. É a mais fácil de medir e a mais generosa: inclui o visitante que foi embora sem dizer nada.

**Resolução confirmada.** Alguém disse que ajudou: um polegar para cima, um "obrigado, deu certo", um CSAT de 4 ou 5. É mais baixa e mais honesta.

Só com a primeira você se engana. O valor está em olhar as três juntas e notar quanto elas se afastam.

## O que o Agents mede

Na aba Análises de cada agente, com intervalo de 7, 30 ou 90 dias, você vê:

- **Conversas e resolvidas.** Uma conversa conta como resolvida quando o agente respondeu pelo menos uma vez e ela não foi transferida para uma pessoa. É uma resolução suposta, e vale ler assim. Os testes do playground ficam de fora.
- **Transferências, com o motivo.** Cada transferência é classificada: por uma palavra-chave que você configurou, por falha do modelo ou por decisão do agente (com o texto que ele deu).
- **Polegares.** Cada resposta do agente pode ser marcada com polegar para cima ou para baixo. É o sinal mais direto, mas chega em pouca quantidade: olhe quantos são, além da porcentagem.
- **Erros por ferramenta e execuções que bateram o limite de passos.** Se o agente chama uma ferramenta que falha com frequência, as respostas que dependem dela saem fracas mesmo com um texto convincente.
- **Detalhamento por canal.** Conversas, resolvidas e transferidas por canal, com o Flow separado da API.
- **Temas.** Agrupados por palavras-chave ou, com a pontuação com IA ligada, pelo tema que o modelo atribuiu a cada conversa.

O que as Análises não têm é uma resolução confirmada estritamente pelo cliente. O mais próximo é combinar os polegares com a pontuação de qualidade, que vem a seguir.

## Pontuação de qualidade: CSAT estimado e seu próprio scorecard

Em Instruções, na seção Scorecard de qualidade, você pode ligar a pontuação com IA. Ela vem desligada, porque usa a cota de IA do workspace. Ligada, cada conversa é pontuada meia hora depois de ficar parada, até 300 por dia por agente, e recebe:

- uma satisfação estimada de 1 a 5,
- o sentimento (positivo, neutro ou negativo),
- um tema,
- se terminou resolvida,
- e um cumpre ou não cumpre para cada critério do seu scorecard.

É uma estimativa feita por um modelo, não a opinião do cliente. Serve para ordenar o que revisar, não para mostrar um número a um investidor.

O scorecard aceita até 10 critérios, um por linha. Escreva-os como coisas que dá para verificar lendo a conversa:

```
Cumprimenta o visitante pelo nome quando o tem
Oferece uma reunião quando perguntam sobre preços
Não promete prazos de entrega
Cita a política de reembolso quando surge um reembolso
```

Um critério como "é simpático" não serve: o modelo sempre diz que sim. "Não promete prazos de entrega" serve, porque a resposta se confere no texto.

## A fila "Para revisar"

O Agents junta numa fila as conversas pontuadas com CSAT 2 ou menos, ou com algum critério do scorecard em falha, que ninguém marcou como revisadas. Você abre cada uma, lê e marca "Revisada" com uma nota se precisar. Chegar a zero importa menos do que fazer cada falha terminar em uma ação: um artigo de ajuda novo, uma instrução mais clara no brief ou mais uma palavra na lista de transferência.

## Alertas quando algo quebra

Entre uma revisão e outra, uma mudança no seu produto pode quebrar o agente numa terça à tarde. O Agents confere a cada hora os polegares para baixo, os erros de ferramentas e os limites de passos, e compara com a média por hora dos sete dias anteriores. Se a última hora chega a um mínimo (3 polegares para baixo, 5 erros de ferramentas ou 3 limites de passos) e é pelo menos três vezes essa média, o dono do workspace recebe um email. Há um limite de um aviso a cada 6 horas por agente, e dá para desligar agente por agente.

## Uma rotina semanal de 20 minutos

1. **Abra as Análises em 7 dias.** Anote conversas, resolvidas, transferências e polegares para baixo. Três números numa planilha bastam para ver a tendência.
2. **Compare com a semana anterior.** Um salto na resolução suposta sem mudança nos polegares nem no CSAT cheira a visitantes desistindo. Uma queda com polegares estáveis costuma ser um tema novo que o agente não cobre.
3. **Veja os motivos de transferência.** Se uma palavra-chave concentra muitas, ou ela é ampla demais ou é um tema que merece o próprio artigo de ajuda.
4. **Esvazie a fila Para revisar.** Dez minutos, uma ação por falha.
5. **Mude uma coisa só.** Um artigo, uma instrução ou um critério. Se mudar cinco, você não sabe qual moveu o número.
6. **Teste a mudança antes de publicar.** O Agents permite enviar uma parte das conversas novas para uma versão salva e comparar resolução, transferências, polegares e CSAT com a atual. Para o passo a passo, veja nosso guia para [testar um agente antes de publicar](/blog/probar-un-agente-de-ia-antes-de-publicarlo).

## O que você não consegue medir aqui

Dois avisos para não prometer demais. O Agents não mostra custo por resolução como um número pronto: o uso de IA é cobrado por tokens, e essa conta você vê no consumo do workspace. E a resolução continua sendo suposta: nenhuma ferramenta sabe o que o cliente pensou ao fechar o chat. Por isso a combinação de polegares, CSAT estimado e revisão humana de uma amostra vale mais do que qualquer porcentagem isolada.

Tudo isso roda no mesmo produto das suas conversas, do seu CRM e da sua base de ajuda, e se você faz self-host, os dados de cada conversa ficam no seu próprio banco. Com um agente novo, na primeira semana olhe os números sem mexer em nada. Na segunda você já sabe onde dói.
