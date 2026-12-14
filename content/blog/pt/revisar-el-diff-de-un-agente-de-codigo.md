---
title: "Como revisar o diff que um agente de código deixa antes do PR"
description: "Um método de dez minutos para revisar o trabalho de um agente de código: o que olhar no diff, como devolver correções e o que o Crew faz hoje. O Crew ainda está em prévia."
date: "2026-12-14"
author: "zerosoft"
tags: ["crew", "orca", "guia"]
---

Quando um agente de código termina, a parte difícil começa: alguém precisa decidir se o que ele deixou pode ser mergeado. O Orca, a IDE open source para rodar vários agentes em paralelo, dedica uma parte da documentação a esse passo. Segundo o [README](https://github.com/stablyai/orca), dá para deixar notas em linhas específicas do diff e devolvê-las ao agente para que ele corrija. Não conseguimos abrir essa página de docs de onde escrevemos, então não vamos descrever como ela funciona por dentro. Podemos contar o método que usamos e qual parte dele o Crew cobre hoje.

O Crew é o app do zerosoft que roda agentes de código em paralelo, cada um na sua própria VM e no seu próprio branch. Hoje está em prévia interna: ainda não é qualquer pessoa que consegue abri-lo. O método abaixo funciona com qualquer agente e qualquer ferramenta de diff. Onde falamos do Crew, está indicado.

## Por que o diff de um agente se revisa diferente

O código escrito por uma pessoa vem com contexto: você sabe quem é, no que estava mexendo, qual era a dúvida. O de um agente vem com um resumo simpático e um monte de linhas. Três coisas se repetem:

- **Faz o pedido e mais alguma coisa.** Renomeia uma função "já que estava ali" ou adiciona um helper que ninguém pediu.
- **Passa nos testes que ele mesmo escreveu.** Se a tarefa era corrigir um bug, um teste novo que verifica a correção não prova que a correção está certa.
- **Mexe em arquivos que não deveria.** Lockfiles, configuração, arquivos gerados.

Por isso a revisão começa pelo escopo, não pelas linhas.

## O método: cinco passadas, dez minutos

### 1. Leia o pedido antes do diff

Releia o que você pediu. Escreva em uma linha a mudança que esperava. Sem essa linha, qualquer diff organizado parece razoável.

No Crew o pedido fica guardado na tarefa, acima do diff, então dá para ler sem sair da tela.

### 2. Olhe a lista de arquivos, não o conteúdo

Antes de abrir um único arquivo, conte quantos mudaram e quais. Um pedido de "corrigir o loop de redirecionamento do login" que mexe em doze arquivos merece uma pergunta. Descarte de cara o que não tem motivo para estar ali: formatação em massa, mudanças no `package-lock.json`, arquivos de CI.

O Crew mostra o diff arquivo por arquivo, com o estado de cada um (novo, alterado, apagado, renomeado) e suas linhas adicionadas e removidas. Cada arquivo se recolhe, e as linhas longas rolam dentro do próprio arquivo em vez de quebrar a página.

### 3. Leia os testes primeiro

Abra os testes novos antes do código. Pergunte-se se eles falhariam sem a correção. Se o agente escreveu um teste que só repete a implementação, você vai notar logo: a asserção compara o resultado com o mesmo cálculo que o código faz.

### 4. Procure o que falta

Um diff só mostra o que mudou. Pense no que deveria ter mudado e não mudou: a migração, o texto traduzido, a entrada no changelog, o caso de erro. Uma lista curta por projeto ajuda. A nossa, para qualquer mudança de interface:

- Está nos três idiomas?
- Fica bom no modo escuro e com 390 pixels de largura?
- Dá para usar com o teclado?

### 5. Rode a mudança

Ler não basta. Baixe o branch e teste o fluxo que mudou. Se você leva mais de dez minutos para conseguir testar, o problema não é o agente: é o seu ambiente de desenvolvimento.

## Como devolver correções

Se algo está errado, há dois caminhos.

**Corrigir você mesmo.** Para um detalhe de uma linha é o mais rápido. Baixe o branch, corrija e dê push.

**Pedir outra rodada ao agente.** Para algo maior, escreva um pedido novo com o que você viu: arquivo, linha e o que esperava. Um pedido como "em `login.ts`, o redirecionamento ignora o parâmetro `next`; faça-o respeitar e adicione um teste que cubra isso" se resolve de primeira. "Está errado, conserte" não.

O Orca deixa isso mais cômodo, porque as notas são escritas sobre as linhas do diff e viajam sozinhas até o agente. No Crew isso ainda não existe: não há notas em linhas nem acompanhamento na mesma tarefa. O que existe é **Rodar de novo**, que inicia uma tarefa nova com o mesmo pedido, e a opção de escrever uma tarefa nova com suas correções. Cada uma trabalha no seu próprio branch, então uma não sobrescreve a anterior.

## O que o Crew faz hoje na revisão

Para você não ter que adivinhar, isto é o que existe, verificado no código:

- **Uma VM e um branch por tarefa.** Cada tarefa roda em uma microVM do Vercel Sandbox com um clone novo do repositório, em um branch `crew/<título>-<id>`. Pode haver até 6 tarefas trabalhando ao mesmo tempo por pessoa, e cada uma é cortada aos 30 minutos.
- **Saída ao vivo, só leitura.** Você vê o que o agente imprime enquanto trabalha. Não dá para digitar nele.
- **Diff com números de linha** antigos e novos, guardado até 400.000 caracteres. Se o diff for maior, o Crew avisa que o que você vê é o começo.
- **Abrir pull request** a partir da tarefa. O servidor monta o commit e o PR com a sua conta do GitHub. A mensagem de commit é o título da tarefa e o PR usa o pedido: ainda não são redigidos a partir do diff.
- **Falha antes de entregar um PR incompleto.** Se o agente deixa arquivos de mais de 1 MB, ou mais arquivos do que cabem no PR, a tarefa termina como "Falhou" com o erro `changes_too_large`. O diff continua visível. Preferimos isso a um PR com arquivos faltando sem você saber.
- **Seu token não chega ao agente.** O token do GitHub é usado para clonar e é apagado da VM antes de o agente rodar. Se ele ainda aparecer na configuração do git, a tarefa falha sem rodar nada.
- **Privada por padrão.** Só quem criou a tarefa a vê. Com **Compartilhar com o workspace**, as pessoas do workspace que também têm esse repositório a leem, só em leitura. Só quem criou abre o PR, cancela ou apaga. Pedir a um colega uma segunda olhada no diff não exige passar credenciais.

## O que falta

Para você não levar uma ideia a mais: o Crew ainda não tem notas em linhas do diff, não consegue mandar ao agente os checks falhando nem os comentários do review, não avisa quando uma tarefa termina, só roda Claude Code e Codex e não deixa editar arquivos à mão. A lista completa está na tabela de paridade do app, e no nosso [roadmap público](/feedback-board/roadmap) a ordenamos pelo que mais nos trava.

Há também uma diferença de fundo com o Orca: o Orca roda na sua máquina com a sua própria assinatura do agente. O Crew roda em uma VM na nuvem com uma chave de modelo configurada no servidor, então quem administra esse servidor paga pelo modelo. E, como é open source sob AGPL, esse servidor pode ser o seu.

## Um modelo para colar no PR

Seja qual for a ferramenta, copie isto na descrição de qualquer PR que venha de um agente:

```
Pedido original: <uma linha>
Arquivos alterados: <n>, fora do escopo: <nenhum / quais>
Testes: <novos e o que verificam>
Testado à mão: <fluxo e resultado>
Falta: <migração, traduções, changelog, ou nada>
```

Preencher leva dois minutos e obriga a fazer as cinco passadas. Se você não consegue completar uma linha, o PR não está pronto.
