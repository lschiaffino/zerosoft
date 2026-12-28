---
title: "Avisos de deploy com falha na Vercel em várias contas"
description: "Que alertas a Vercel envia quando um deploy falha, onde eles ficam curtos se você usa várias contas ou times, e como montar um painel único com o Fleet."
date: "2026-12-06"
author: "zerosoft"
tags: ["fleet", "vercel", "guia"]
---

A Vercel explica no seu [guia de avisos de deploy com falha](https://vercel.com/kb/guide/how-do-i-get-notified-when-my-vercel-deployment-fails) como ficar sabendo quando um build quebra. Para um projeto em uma conta, isso basta. O problema aparece quando você trabalha com sua conta pessoal, o time de um cliente e o da sua empresa: os avisos chegam por três lugares, cada um com sua configuração, e ninguém tem uma visão de "o que está quebrado agora".

Este post mostra o que a Vercel entrega de fábrica, que lacuna sobra com várias contas e como cobrimos isso com o Fleet, o app da zerosoft para acompanhar deploys, pull requests e agentes de código em um só lugar. Também diz o que o Fleet ainda não faz, o que importa neste tema.

## O que a Vercel já resolve

Segundo a [documentação de notificações da Vercel](https://vercel.com/docs/notifications), quem criou o deploy recebe um alerta quando ele falha, com web e email ativados por padrão. Os canais mudam nas configurações de notificação do time, na opção de falhas de deploy. Para mandar eventos a um canal do Slack, a Vercel oferece um [app do Slack](https://examples.vercel.com/marketplace/slack) configurado com o comando `/vercel subscribe`.

Isso cobre bem o caso típico: um time, um canal, alguém que sabe o que fazer quando avisa. Antes de acrescentar qualquer coisa, confira isto em cada time da Vercel que você usa:

1. Seu email está ativo para falhas de deploy.
2. O canal do Slack inscrito é o que as pessoas realmente olham.
3. Os previews não inundam o canal. Se todo mundo silencia um canal barulhento, o alerta de produção se perde junto.

## Onde fica curto com várias contas

Os alertas da Vercel funcionam por conta ou time. Se você cuida de três, tem três configurações para manter e nenhuma tela que reúna o estado. Três situações concretas:

- Seu deploy falhou, mas o alerta foi para o autor de outro commit, porque quem fez o push foi um colega.
- Você trocou de time no seletor da Vercel e esqueceu de olhar o outro.
- Um push para produção ficou vermelho às 18h de uma sexta, e o email estava no meio de trinta outros.

Um alerta diz que algo aconteceu. O que falta é um lugar para olhar quando você pergunta "está tudo verde?".

## Um painel com todas as contas

O Fleet conecta uma ou mais contas ou times da Vercel com um token, e uma ou mais contas do GitHub. Com isso monta três telas:

- **Agora**: um resumo com agentes trabalhando, pull requests abertos, checks em vermelho e deploys em andamento, somando todas as contas.
- **Deploys**: os deploys de todos os seus times, com estado (compilando, na fila, pronto, falhou, cancelado), branch, commit e pull request. Cada projeto marca qual deploy serve produção. Dá para filtrar por projeto e por estado.
- **Pull requests**: os abertos nos seus repositórios, com o estado combinado dos checks, auto-merge e conflitos.

Para a sua pergunta das 18h de sexta, filtre Deploys pelo estado **Falhou** e veja todos os times de uma vez. Se o deploy que serve produção é um mais antigo e verde, os usuários não estão vendo o quebrado e você tem tempo de investigar com calma.

## Como conectar, passo a passo

1. Na Vercel, entre em Account settings, depois em Tokens, e crie um token com escopo para o time que quer acompanhar. Um token por time.
2. No Fleet, abra Ajustes e cole o token em Vercel. Use **Verificar token** e escolha se é a conta pessoal ou um time.
3. Escolha os projetos a acompanhar. Se não escolher nenhum, o Fleet acompanha todos.
4. Repita com **Conectar outra** para cada time. O limite é de 20 contas por pessoa.
5. Opcional: conecte o GitHub com um token fine-grained somente leitura (Pull requests, Actions, Contents, Commit statuses e Metadata) e escolha até 15 repositórios por conta.

O Fleet só lê. Com o token da Vercel ele lê projetos e deploys e nunca altera nada. Cada pessoa vê apenas as próprias contas conectadas: o resto do workspace não as vê. Ao desconectar uma conta, o Fleet apaga o token e o que sincronizou.

## Limites que vale conhecer

Aqui somos explícitos, porque neste tema a diferença entre "avisa" e "mostra" importa:

- **O Fleet não avisa de um deploy com falha.** Ele mostra em vermelho em Deploys e conta em Agora, mas hoje não envia email, push nem mensagem por esse evento. O aviso por WhatsApp do Fleet é para agentes de código: escreve no seu próprio chat quando um agente termina ou espera por você. Para deploys, continue usando os alertas da Vercel e deixe o Fleet como o lugar para olhar.
- **Não é ao vivo.** O Fleet sincroniza a cada 5 minutos ou quando você toca em **Atualizar**. Ainda não usa webhooks da Vercel nem do GitHub.
- **Sem logs do build.** Você tem o estado e o link do deploy na Vercel; para ler por que falhou, é preciso ir até lá.
- **Sem redeploy nem volta atrás.** Promover ou fazer rollback continua sendo na Vercel.
- **Traz os 15 deploys mais recentes por projeto.** É uma visão do recente, não um histórico.

## Uma rotina que funciona

Uma rotina curta usando as duas ferramentas juntas:

1. Os alertas da Vercel ficam ligados para produção, em um canal que mais de uma pessoa acompanha.
2. Duas vezes por dia (ao começar e antes de encerrar) abra Agora no Fleet e confira os contadores de checks em vermelho e deploys em andamento.
3. Se algo estiver vermelho, vá em Deploys, filtre por **Falhou**, abra o deploy na Vercel e leia o log.
4. Se o vermelho vem de um pull request, a tela de pull requests mostra quais checks falham antes de você abrir o GitHub.

São cinco minutos por dia, e a vantagem é que não depende de um email chegar.

## Quanto custa

O Fleet faz parte do core AGPLv3 da zerosoft. No seu servidor custa $0, e o guia para subir é [self-hosting com Docker, passo a passo](/blog/self-hosting-con-docker-paso-a-paso). Na zerosoft Cloud você paga por uso e os assentos não são cobrados. Seus tokens ficam guardados cifrados no seu banco, que no self-host é seu.

Se o que você precisa é de um alerta imediato quando produção falha, os alertas da própria Vercel servem melhor hoje. Se precisa de uma visão única de várias contas, o Fleet já tem.
