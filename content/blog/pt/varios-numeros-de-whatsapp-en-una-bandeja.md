---
title: "Vários números de WhatsApp em uma caixa só: como organizar"
description: "Como uma equipe pequena atende vendas, suporte e cobrança numa caixa de WhatsApp compartilhada: um dono por linha, cores, quem vê o quê e como responder sem duplicar conversas."
date: "2026-12-21"
author: "zerosoft"
tags: ["lines", "periskope", "whatsapp", "guia"]
---

Uma equipe pequena acaba com três ou quatro números de WhatsApp sem ter planejado isso. O de vendas, o de suporte, o do dono e o que foi comprado para cobrança. Cada um mora num celular diferente, ninguém sabe qual tem mensagens não lidas e o cliente que escreveu para o número errado espera uma resposta que ninguém vê.

A Periskope, que vende uma caixa de WhatsApp para equipes, [publicou um guia sobre como gerenciar vários números numa caixa só](https://periskope.app/blog/how-to-manage-multiple-whatsapp-numbers-from-one-inbox). Ele parte da mesma dor. Aqui vai a nossa versão, com o Lines, a caixa de WhatsApp da zerosoft (AGPL, self-host por $0 ou zerosoft Cloud), e com o que dá para decidir antes de conectar o primeiro número.

## Antes de conectar qualquer coisa: três decisões

Uma caixa com muitos números fica bagunçada quando ninguém decidiu estas coisas. Anote numa folha:

1. **Para que serve cada número.** Um número, um propósito: vendas, suporte, cobrança. Se um número faz duas coisas, as conversas se misturam e os relatórios deixam de servir.
2. **Quem é responsável por cada um.** Uma pessoa com nome e sobrenome, não "a equipe". É quem fica sabendo quando o número cai.
3. **Quem precisa ver o quê.** A cobrança provavelmente não deveria ficar visível para todo mundo.

Com isso resolvido, a configuração leva alguns minutos e o resto é hábito.

## Conectando os números

No Lines cada número é uma linha. Você conecta em Configurações › Números, de duas formas, escolhidas por linha:

- **Por QR**, escaneando pelo celular, no nosso servidor de Evolution API ou no seu próprio gateway WAHA ou Evolution API. É o que permite gerenciar grupos. Usa uma sessão não oficial do WhatsApp Web, e o WhatsApp pode restringir um número usado assim, principalmente se você adiciona muitos desconhecidos de uma vez ou manda mensagens que ninguém pediu.
- **Com a API oficial da Meta (Cloud API)**, para conversas 1:1, mídia e templates. Segundo [a documentação](https://docs.periskope.app/get-started/connect-whatsapp.md), a Periskope não vincula números da API do WhatsApp; o Lines vincula, embora essa parte só tenha sido testada contra uma API simulada, não com WhatsApp real.

Um workspace aceita até 50 números. Para uma equipe pequena, esse teto nunca aparece.

Para ser honesto: a conexão por QR também foi testada contra um gateway simulado e ainda não com um número real. As telas e o fluxo existem e funcionam, mas na nossa [tabela de paridade com a Periskope](/products/lines) essas linhas aparecem como parciais até passarem pelo WhatsApp de verdade. Comece com um número de teste.

## Um dono, um nome e uma cor por linha

Configurações › Números lista cada linha numa tabela: nome, número, dono, status, a hora da última mensagem (sem conteúdo) e quantas conversas estão abertas. Dá para buscar e ordenar por qualquer coluna, e o cabeçalho fica fixo enquanto a tabela rola.

Vale deixar três coisas prontas no primeiro dia:

- **Renomeie a linha** na própria fileira: "Vendas BR", "Suporte", "Cobrança". Um número sozinho não diz nada a ninguém.
- **Escolha o dono.** O dono é a pessoa responsável pela linha. Ele sempre vê as conversas dela, mesmo que a linha seja restrita, e se um admin permitir que conecte números, também pode reconectar, renomear, compartilhar e excluir. Só um admin troca o dono, e há um botão que atribui dono de uma vez a todas as linhas que não têm. As conversas são atribuídas a outras pessoas: o dono responde pela linha.
- **Escolha uma cor** na paleta curta. A lista de conversas mostra um ponto dessa cor em cada conversa, e a mesma cor aparece no seletor de linha e em "Responder de". Com cinco números, ver de relance por qual deles a mensagem entrou evita erros.

Se uma linha desconecta, o Lines avisa e deixa você escanear o QR de novo. O dono da linha é quem deveria receber esse aviso.

## Quem vê o quê

É a parte mais subestimada. Cada linha pode ficar aberta a todo o workspace ou restrita. O que cada pessoa vê:

- Um **admin** vê todas as linhas.
- Um **member** vê as linhas abertas a todo o workspace, as suas e as que foram compartilhadas com ele.
- No seu **espaço pessoal** você vê as linhas que adicionou ali, e não as de um workspace.

Quando várias linhas têm o mesmo tipo de acesso, os grupos de linhas (Vendas, Operações) permitem dar a uma pessoa ou a uma equipe todas as linhas de um grupo de uma vez, inclusive as que você adicionar depois. Se você exclui um grupo, as linhas continuam lá, sem grupo, e quem as via só por esse grupo deixa de vê-las.

Uma regra prática: restrinja tudo e abra o que for preciso. É mais fácil dar acesso do que explicar por que alguém leu uma conversa de cobrança.

## Trabalhando com todas as linhas ao mesmo tempo

Na caixa há um seletor: escolha uma linha ou veja todas juntas. A escolha é lembrada por pessoa. Quando você vê todas, cada conversa mostra a etiqueta da sua linha.

O caso que poucos guias cobrem é o de um contato ou um grupo que fala com dois dos seus números. No Lines é **uma linha só** na lista, com as não lidas de todas as linhas. Ao abrir, aparecem as mensagens de todas em ordem, sem as cópias que um grupo manda para cada número, e cada mensagem diz por qual linha chegou. Ler, arquivar, adiar ou fechar vale para todas as linhas. Só contam as linhas que aquela pessoa pode ver.

Para responder, o campo de escrever mostra **Responder de**, por padrão na linha da última mensagem. Tudo o que você manda sai pela linha escolhida. Não dá para escolher linhas desconectadas nem linhas que saíram do grupo, e uma conversa 1:1 só é respondida por linhas que já têm essa conversa. Esse último limite evita escrever pela primeira vez a um cliente a partir do número errado.

## Uma rotina semanal

Com as decisões tomadas, a manutenção é pequena:

- **Toda manhã:** abrir a caixa em "todas as linhas" e passar pelas não lidas.
- **Uma vez por semana:** olhar a tabela de Configurações › Números. Uma linha com status caído, ou com a última mensagem de dias atrás, é a que precisa de revisão.
- **Sempre que alguém entra ou sai da equipe:** revisar donos e acessos.

## O que ainda falta

- Muitas linhas que dependem do WhatsApp foram testadas contra um provedor simulado e ficam parciais até testarmos com números reais.
- Os números da Cloud API oficial não criam grupos nem administram membros. Isso passa por uma linha conectada por QR.
- Não há apps nativos na App Store nem no Google Play. Há um app instalável com notificações push.

## Preço

Self-host a $0 com AGPLv3, com todas as funções. Você roda o gateway de WhatsApp ou paga à Meta pela API oficial. O zerosoft Cloud tem plano grátis para começar e depois você paga por uso; os assentos não são cobrados, então incluir mais uma pessoa na equipe não muda a fatura. A Periskope cobra por assento (o plano Starter custa perto de $25 por assento por mês na [lista de preços](https://periskope.app/pricing) deles); a comparação completa está em [Lines vs Periskope](/compare/periskope-alternative).

Se você ainda não tem um padrão para montar os grupos dos seus clientes, o próximo passo é [um modelo de grupo de WhatsApp para cada cliente novo](/blog/plantillas-de-grupo-de-whatsapp-para-clientes).
