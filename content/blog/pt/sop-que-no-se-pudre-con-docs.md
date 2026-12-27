---
title: "SOP que não apodrece: procedimentos no Docs"
description: "Como escrever um SOP no Docs e mantê-lo atualizado: páginas verificadas que vencem, aviso ao dono, modelo próprio, sugestões de edição e bloqueio de páginas."
date: "2026-12-17"
author: "zerosoft"
tags: ["docs", "notion", "guia"]
---

O guia do Notion sobre [modelos de SOP para startups](https://www.notion.com/blog/sop-template-for-startups) sugere partir de um modelo com propósito, contexto, definições, ferramentas, papéis e o procedimento em si, e acrescentar apêndices como perguntas frequentes, leituras, capturas de tela e vídeos. É um bom esqueleto.

O que nenhum modelo resolve é o dia em que o procedimento deixa de ser verdade. Alguém troca de provedor de cobrança, o SOP "Como emitir uma fatura" continua descrevendo o antigo e uma pessoa nova o segue à risca. Este post monta um SOP no Docs pensando nesse dia: ele tem dono, tem data de vencimento e pode ser corrigido sem que ninguém sobrescreva ninguém.

## O que é um SOP e quando vale a pena

Um SOP é a versão escrita de algo que você faz mais de uma vez e quer que saia igual, não importa quem faça. Não precisa de um para tudo. Escreva quando acontecer algo destes:

- Uma tarefa é feita por uma única pessoa e ninguém a cobre nas férias.
- A mesma pergunta chega ao chat pela terceira vez.
- Um erro repetido custa dinheiro ou clientes (uma fatura errada, um deploy sem aviso).

Para algo que você faz uma vez por ano, uma nota de três linhas basta.

## O modelo: uma página, sete blocos

O Docs traz uma galeria de 16 modelos, e nenhum é de SOP. Monte o seu uma vez. Crie uma página vazia e cole este Markdown (o Docs transforma títulos, listas e tarefas em blocos ao colar):

```
## Para que serve
Uma frase: o resultado que este procedimento produz.

## Quando se usa
O gatilho. Exemplo: "Quando um cliente pede para mudar de plano".

## Quem faz e quem revisa
- Responsável:
- Substituto:

## Antes de começar
- [ ] Acesso a:
- [ ] Dados que você precisa ter à mão:

## Passos
1. Um passo que começa com um verbo.
2. Um passo, uma ação.

## Se algo der errado
O que se verifica primeiro e quem é avisado.

## Como saber que terminou
O resultado que dá para ver ou conferir.
```

Depois, no menu da página, escolha **Salvar como modelo**. O Docs copia a página como ela está naquele momento e a coloca nos modelos do seu workspace, no início do Docs. Cada SOP novo parte dali. O limite é de 100 modelos por workspace, de sobra para este uso.

## Como escrever os passos

As regras que mais pesam, em ordem:

1. **Um verbo por passo.** "Abra o painel de cobrança" é um passo. "Confira o painel e veja se o cliente está certo" são dois.
2. **O dado exato, não a referência.** "Escolha o plano Equipe" funciona. "Escolha o plano que couber" obriga a perguntar.
3. **Passos opcionais vão num toggle.** O bloco **Lista recolhível** (digite **/** e busque) esconde os casos raros e a página principal fica curta. Aninham com Tab até seis níveis.
4. **O perigoso vai num destaque.** Um bloco **Destaque** antes do passo irreversível ("Isto envia o email ao cliente") trava quem lê na diagonal.
5. **Os links vão onde o passo acontece.** Digite `[[` e o título de outra página para ligar o SOP vizinho, ou `@` para nomear uma pessoa. Cmd+P busca em títulos e conteúdo, então um título concreto ("Emitir uma fatura") se encontra sozinho.

## A parte que quase ninguém faz: o vencimento

Esta é a razão do título. O Docs permite **verificar** uma página: no menu da página, **Verificar página**, você escolhe por quanto tempo vale (7, 30, 90, 180 ou 365 dias, ou sem vencimento) e quem é o dono. A página mostra um check de "Verificada", e o mesmo check aparece nos resultados de busca.

Quando a data chega, o dono recebe um aviso no app e por email com um link para revisar a página. Há um aviso por página e por vencimento. Se o SOP continua correto, **Verificar de novo**. Se não, corrija e verifique. Enquanto isso a página mostra "Verificação vencida", e quem a abre sabe que ela não está garantida.

Uma forma razoável de escolher o prazo:

| Tipo de SOP | Prazo |
|---|---|
| Mexe com dinheiro, contratos ou dados de clientes | 90 dias |
| Depende de uma ferramenta que muda muito | 90 dias |
| Rotina interna estável (entrada de pessoas, rituais) | 180 ou 365 dias |
| Política que só muda por decisão explícita | Sem vencimento |

O início do Docs lista a wiki com o estado de verificação de cada página, então uma vez por mês quem cuida de operações vê o que venceu e distribui as revisões. Ninguém precisa lembrar de nada.

Um aviso: a verificação diz que há uma revisão pendente, ela não revisa nada. Se o dono clica em "Verificar de novo" sem ler, o check mente. Isso é hábito de equipe, não problema da ferramenta.

## Mudanças sem colisão: sugerir em vez de editar

Um SOP editado por dez pessoas perde a coerência. Dois mecanismos ajudam:

- **Sugerir mudanças** (menu da página): o que você digita ou apaga vira sugestão, com inserções sublinhadas e remoções riscadas. Quem tem edição aceita ou rejeita uma a uma ou todas, e o dono da página recebe um aviso. Quem só pode comentar também pode sugerir. Funciona em blocos de texto.
- **Bloquear página**: para um SOP crítico, bloqueie e ninguém edita até alguém com edição desbloquear. Os comentários continuam abertos. Cada bloqueio fica no registro de auditoria. Há também "Desbloquear só para mim" para corrigir algo sem abrir para os demais.

Se algo der errado, o **Histórico de versões** guarda as últimas 50 versões de cada página, mostra o que mudou bloco a bloco e permite restaurar.

## Executar sem sujar o original

Para um SOP que se executa com caixinhas (um fechamento de mês, um cadastro de cliente), duplique a página, renomeie com a data ("Fechamento 2026-12") e marque ali. O original fica limpo e as cópias são o registro de que foi feito.

## De zero a cinco SOPs em uma semana

1. **Segunda:** salve o modelo acima.
2. **Terça:** liste as cinco tarefas que mais geram perguntas no chat.
3. **Quarta e quinta:** escreva duas por dia. Peça a quem faz a tarefa que dite os passos enquanto você digita.
4. **Sexta:** peça a alguém que nunca fez a tarefa que a execute só com a página. Cada dúvida é um passo que falta.
5. **Depois:** verifique cada página com seu prazo e seu dono.

## O que o Docs ainda não tem

- Não há modelo de SOP embutido: você o monta uma vez e salva.
- A exportação em PDF usa as fontes padrão de PDF, então páginas em alfabetos como cirílico ou grego não saem em PDF (a página oferece Imprimir pelo navegador).

## Quanto custa

O Docs faz parte da suíte zerosoft e é AGPLv3. No seu servidor custa $0. No zerosoft Cloud há plano gratuito para começar e depois você paga pelo uso (armazenamento, entre outras coisas); os assentos não são cobrados, então incluir a equipe toda na wiki não muda a conta. Se seus SOPs estão hoje no Notion, [o guia de migração](/blog/migrar-de-notion-a-docs) mostra como trazê-los, e [a comparação completa](/blog/zerosoft-docs-vs-notion) tem o detalhe. Para montar a wiki ao redor, veja [Uma wiki interna com o Docs, passo a passo](/blog/wiki-interna-con-docs) ou a página do [Docs](/products/docs).
