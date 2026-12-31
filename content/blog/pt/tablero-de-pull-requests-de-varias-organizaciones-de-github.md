---
title: "Painel de pull requests de várias organizações do GitHub"
description: "Veja numa só tela os pull requests abertos de várias contas e organizações do GitHub, com checks e conflitos, e o que o Fleet cobre e o que ainda não faz."
date: "2026-12-18"
author: "zerosoft"
tags: ["fleet", "github", "guia"]
---

O GitHub reformulou a página de pull requests e a liberou para todos, segundo o [anúncio no changelog](https://blog.github.com/changelog/2026-07-09-new-pull-requests-dashboard-is-now-generally-available/): uma caixa de entrada com pedidos de revisão, pull requests que precisam de ajustes e os prontos para mergear, filtros padrão e buscas que combinam condições com AND e OR para abranger várias organizações. Se o seu dia acontece dentro do GitHub, essa caixa é a primeira coisa a testar.

Este post parte de outra pergunta. E quando você não quer saber "o que espera a minha revisão", e sim "o que está parado, em vermelho ou com conflito em tudo o que eu mantenho"? Vamos montar essa visão com o Fleet, o app da zerosoft para acompanhar pull requests, deploys e agentes de código, e dizer com clareza o que falta nele em relação ao GitHub.

## Duas perguntas diferentes

A caixa de entrada do GitHub gira em torno de você: o que pediram, o que você escreveu, onde te mencionaram. É a ferramenta certa para o trabalho de revisão.

Um painel por repositório responde outra coisa: onde o trabalho está travando. Ajuda quando:

- Você mantém repositórios na conta pessoal, na organização da empresa e na de um cliente.
- Você é quem confere o estado geral antes de uma reunião ou no fim da semana.
- Agentes de código abrem pull requests e você quer ver rápido quais passam nos checks.

Nesses casos, abrir três organizações uma a uma custa mais que a própria revisão.

## O que o Fleet mostra

A tela **Pull requests** do Fleet reúne os pull requests abertos de todas as contas do GitHub que você conectou, agrupados por repositório. De cada um mostra:

- título, número, autor e branch;
- linhas adicionadas e removidas, com o número de arquivos alterados ao passar o mouse;
- o status combinado dos checks do último commit (verde, vermelho ou rodando);
- se é rascunho, se tem auto-merge ativado, se tem conflitos e se está atrás da branch base;
- há quanto tempo foi atualizado.

No topo há uma busca por título, número, autor, branch ou repositório, um filtro pelo estado dos checks e, havendo mais de um repositório, um filtro por repositório. Abaixo da lista aparecem as últimas execuções de workflows e os releases recentes.

## Passo a passo

1. No GitHub, vá em Settings, Developer settings, Fine-grained tokens e crie um token somente leitura com acesso aos repositórios que quer acompanhar. O Fleet pede Pull requests, Actions, Contents, Commit statuses e Metadata. Um token fine-grained pertence a um único dono (sua conta ou uma organização), então você vai criar um por dono.
2. No Fleet, abra Ajustes, cole o token em GitHub e use **Verificar token**.
3. Escolha os repositórios. O limite é 15 por conta, então escolha os que importam: os que recebem pull requests de verdade.
4. Repita com **Conectar outra** para cada organização. Dá para ter até 20 conexões somando GitHub e Vercel.
5. Abra **Pull requests**. O Fleet sincroniza a cada 5 minutos ou quando você aperta **Atualizar**.

## Quatro filtros para triar em cinco minutos

Com tudo conectado, estas leituras informam mais do que olhar a lista inteira:

**Checks em vermelho.** Filtre por "Checks em vermelho". São pull requests que ninguém consegue mergear sem trabalho extra. Se o mesmo repositório aparece com vários, provavelmente algo na branch base está falhando, e não cada mudança.

**Com conflitos.** Procure a marca "Conflitos". Um pull request em conflito não anda sozinho, e quanto mais tempo passa, mais difícil resolver. "Atrás da branch base" é a versão leve do mesmo problema.

**Com auto-merge.** Os que têm auto-merge ativado só esperam os checks passarem. Não precisa olhar.

**Os velhos.** Veja a hora de atualização no fim de cada linha. Um pull request parado há duas semanas é uma decisão pendente: mergear, fechar ou perguntar.

Com vinte pull requests abertos, essa passada deixa dois ou três que precisam de uma pessoa hoje.

## O que o Fleet não faz

Aqui o painel fica atrás do GitHub, e vale saber antes de depender dele:

- **Não mostra pedidos de revisão nem o estado das reviews.** Não sabe se pediram a sua revisão nem se um pull request já foi aprovado. Para isso, use a caixa de entrada do GitHub.
- **É somente leitura.** Não revisa, comenta, mergeia nem fecha pelo app. Cada linha leva ao GitHub.
- **Traz os 30 pull requests abertos atualizados mais recentemente por repositório.** Num repositório com mais, os mais antigos não aparecem.
- **Não mostra cada check nem seus logs.** Só o status combinado do último commit.
- **Não é instantâneo.** Ainda não usa webhooks do GitHub: sincroniza a cada 5 minutos ou em **Atualizar**.
- **Não avisa.** Um pull request que fica vermelho aparece no painel, mas o Fleet não manda mensagem por esse evento. Os avisos de WhatsApp do Fleet são para agentes de código.

## Como combinar com o GitHub

Uma rotina curta que usa cada ferramenta no que faz melhor:

1. No começo do dia, abra a caixa de entrada do GitHub e resolva o que pediram para você revisar.
2. Antes de fechar a semana, abra **Pull requests** no Fleet, filtre por vermelho e por conflitos e decida o que destrava na segunda.
3. Se você trabalha com agentes de código, a tela **Agora** do Fleet resume agentes trabalhando, pull requests abertos e checks em vermelho.

## Privacidade e custo

O token do GitHub fica guardado no seu banco de dados, e cada pessoa vê só as próprias conexões, não o resto do workspace. Ao desconectar uma conta, o Fleet apaga o token e o que sincronizou. Como o token é somente leitura, o pior que o Fleet pode fazer com ele é ler.

O Fleet faz parte do core AGPLv3 da zerosoft. Self-host custa $0 (há um guia em [self-hosting com Docker passo a passo](/blog/self-hosting-con-docker-paso-a-paso)). Na zerosoft Cloud você paga por uso e os assentos não são cobrados. Se o seu problema é a Vercel e não o GitHub, leia [avisos de deploy com falha em várias contas da Vercel](/blog/avisos-de-deploy-fallido-en-varias-cuentas-de-vercel).
