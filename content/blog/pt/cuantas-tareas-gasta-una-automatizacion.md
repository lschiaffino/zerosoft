---
title: "Quantas tarefas uma automação gasta e como gastar menos"
description: "Como o Zapier conta tarefas, quanto custa um formulário que registra em planilha e avisa no Slack, e cinco ajustes no Flow para fazer o mesmo com menos passos."
date: "2026-12-07"
author: "zerosoft"
tags: ["flow", "automação", "custos"]
---

No primeiro mês com uma ferramenta de automação quase ninguém olha o contador. No segundo, chega um email dizendo que você usou 90% da cota e você não sabe qual fluxo consumiu. Entender como cada passo é contado evita essa surpresa e também mostra qual desenho compensa, mesmo quando sua ferramenta não cobra por passo.

## Como o Zapier conta

Segundo a [central de ajuda](https://help.zapier.com/hc/en-us/articles/8496196837261-Tasks-in-Zapier), uma tarefa é uma ação que o Zapier executa com sucesso. Triggers não contam, nem os passos de Filter e Paths, nem os que falham ou que nunca rodam porque um filtro anterior parou o Zap. Os preços mudam, então confira a [página de planos](https://zapier.com/pricing): na hora em que escrevo, o plano grátis traz 100 tarefas por mês e o Professional começa em US$ 19,99 por mês.

Com essa regra, todo passo de ação é uma tarefa. Veja um caso.

## O exemplo: formulário, planilha e aviso

Um formulário de contato. Quando alguém envia, você quer duas coisas: uma linha nova na planilha e uma mensagem no Slack. São duas ações, ou seja, duas tarefas por envio.

- 40 envios por mês: 80 tarefas. Cabe no plano grátis.
- 300 envios por mês: 600 tarefas. Já precisa de plano pago.
- Você soma uma terceira ação (um email de confirmação): 900 tarefas.

Nada disso é caro isoladamente. O problema é que o custo cresce por dois lados ao mesmo tempo: mais envios e mais passos por envio. E cada ideia nova ("vamos avisar também o dono da conta") se paga todo mês.

## Como fica no Flow

No Flow o mesmo caso leva três nós:

1. **Trigger de formulário.** O Flow hospeda o formulário com os campos que você definir (nome, email) e dispara ao enviar. Se você já tem um formulário próprio, use um **Webhook de entrada** e leia os dados com `{{trigger.body.email}}`.
2. **Google Sheets: adicionar linha.** Operação `append`, uma coluna por dado.
3. **Slack: enviar mensagem.** Canal e texto com template: `Novo contato: {{trigger.body.email}}`.

No seu servidor não existe contador de tarefas: self-host custa US$ 0 e as execuções não são medidas. No zerosoft Cloud você paga por workspace e por uso (cliques, reservas, emails e armazenamento), e os assentos não são cobrados. Ainda assim, um flow com menos passos é mais fácil de ler, falha menos e termina antes. Estes são os ajustes que usamos.

## 1. Corte cedo com um Filtro

Se 30% dos envios são spam ou testes internos, não deixe chegarem aos passos caros. Coloque um nó **Filtro** logo depois do trigger, com condições como "o email não está vazio" e "o email não termina em @suaempresa.com". O que não passa no filtro termina ali. É a mesma lógica do Zapier, só que no Flow isso também poupa cota de emails e chamadas a APIs de terceiros.

## 2. Junte em um resumo em vez de avisar a cada evento

Um aviso por envio num canal do Slack vira ruído. Com um trigger de horário (por exemplo, todo dia às 9) você lê o que se acumulou (por exemplo, linhas que cada envio deixou numa tabela do Flow) e manda uma única mensagem. O nó **Merge / Aggregate** em modo Aggregate aceita operações como `count`, `sum`, `collect` e `join`: com `join` você monta uma lista de emails separados por vírgula, com `count`, o total. Uma mensagem por dia substitui dezenas.

## 3. Evite duplicados antes de escrever

Se a mesma pessoa envia duas vezes, você quer duas linhas? As **tabelas do Flow** têm a operação `upsert`: você busca por uma coluna (o email) e atualiza se já existir. É um passo a mais, mas poupa limpar a planilha à mão e evita avisar duas vezes sobre a mesma pessoa.

## 4. Use um Loop com limite, não uma chamada por linha

Se você recebe uma lista (um pedido com vários produtos), um **Loop** percorre os itens em um único flow. Por padrão processa até 50 e o máximo é de 100 itens por Loop. Cada Loop reserva os passos de que precisa antes de começar, então uma execução não fica pela metade: se não couber no teto de 1.000 passos por execução, falha antes de rodar qualquer coisa.

## 5. Limite o que você guarda

O histórico guarda entrada e saída de cada passo. A retenção se configura por workspace entre 7 e 365 dias (30 por padrão). Se seu flow lida com dados pessoais, um prazo curto é mais prudente.

## Que limites o Flow tem hoje

Para não ser pego de surpresa:

- Uma execução admite até 200 passos (até 1.000 com Loops).
- O nó Email envia até 300 emails por dia por workspace, ajustável com a variável `FLOW_EMAILS_PER_DAY` se você hospedar.
- O nó Código roda até 300 vezes por hora e 2.000 por dia por workspace.
- Os triggers de apps de terceiros usam polling (RSS, URLs JSON, Google Sheets) ou webhook. Não há triggers instantâneos nativos.
- As credenciais são coladas à mão: ainda não há conexão OAuth em um clique.

## Uma conta rápida para o seu caso

Antes de escolher a ferramenta, faça esta conta numa planilha:

1. Liste cada fluxo e suas ações (sem contar o trigger).
2. Estime os eventos por mês de cada um.
3. Multiplique ações por eventos e some.
4. Some 30% para novas tentativas, testes e fluxos novos.

Se o resultado passar do seu plano atual, você tem dois caminhos: reduzir passos com os ajustes acima, ou mover os fluxos de maior volume para uma ferramenta que não cobre por passo. Os de pouco volume podem ficar onde estão.

Para testar o exemplo completo, comece por [webhooks de entrada no Flow](/blog/webhooks-entrantes-en-flow) e siga com [o que automatizar primeiro](/blog/que-automatizar-primero).
