---
title: "Quiz de recomendação que capta leads, passo a passo no Forms"
description: "Como montar um quiz que recomenda um plano conforme as respostas e leva o contato ao seu CRM: pontos por opção, finais por pontuação, UTM e o que acompanhar."
date: "2026-12-08"
author: "zerosoft"
tags: ["forms", "typeform", "guia"]
---

Um quiz de recomendação faz uma pergunta útil para quem responde ("qual plano combina comigo?") e uma útil para você ("com quem estou falando, e sobre o quê?"). No fim a pessoa vê uma recomendação e você fica com um email e com as respostas que a justificam. A Typeform tem [modelos de quizzes para captar leads](https://www.typeform.com/templates/c/quizzes/lead-generation-quizzes/) e [casos publicados](https://typeform.com/help/a/how-beardbrand-generated-150-k-leads-with-a-stylish-personality-quiz-360054175992) que mostram a ideia. Esta é a versão para o Forms, o app de formulários da zerosoft, com o que cada peça faz e onde estão os limites.

## O exemplo que vamos montar

Um estúdio de design inventado (os números são de exemplo) oferece três pacotes de manutenção de sites. O quiz tem quatro perguntas, um email e três finais:

- **Autoatendimento:** um guia e uma ligação de 15 minutos.
- **Base:** alterações mensais e suporte por email.
- **Completo:** alterações ilimitadas e reunião quinzenal.

Cada resposta soma pontos, e o total decide qual final aparece.

## Passo 1: comece pelo modelo Quiz

No Forms clique em **Novo formulário**, escolha o modelo **Quiz** e ative **Com lógica**. Ele vem com três perguntas de exemplo, uma variável de pontuação chamada `score` e dois finais ("Você fez {{score}} de 3"). Serve para ver a mecânica funcionando. Depois você troca tudo, mas vale deixá-lo aberto ao lado do que está montando.

A variável `score` sempre existe, e em qualquer texto de pergunta ou de final você pode inserir `{{score}}` para mostrar o total.

## Passo 2: perguntas com pontos por opção

Na aba **Perguntas** adicione perguntas de múltipla escolha. Cada opção tem um campo de pontos (o editor chama de "Pontos da opção n"): quando alguém a escolhe, esse número é somado a `score`. Valores negativos funcionam, de -1000 a 1000.

Para o estúdio de exemplo:

| Pergunta | Opções e pontos |
|---|---|
| Quantas vezes por mês seu site muda? | Quase nunca (0), Uma ou duas (1), Mais de três (2) |
| Quem edita hoje? | Eu mesmo (0), Alguém da equipe de vez em quando (1), Ninguém sabe como (2) |
| O que acontece se o site cair por um dia? | Nada grave (0), Perdemos contatos (1), Perdemos vendas (2) |
| Quanto tempo quer dedicar a isso? | Gosto de fazer (0), O necessário (1), Nenhum (2) |

O máximo é 8 pontos e o mínimo 0. Uma dica de design: não coloque sempre a opção de mais pontos no final. Se a pessoa percebe, responde pelo resultado que quer, não pelo que combina com ela.

## Passo 3: três finais e as regras que os escolhem

Em **Finais** use **Adicionar final** até ter três: `end_self`, `end_base` e `end_full`. Em cada um escreva a recomendação. Dá para inserir o nome e a pontuação: "Obrigado, {{name}}. Você fez {{score}} de 8: o pacote Base combina com você". Cada final também pode redirecionar para um endereço https (a página do pacote ou uma agenda, por exemplo), levando as respostas e a pontuação como parâmetros da URL.

Agora a lógica. Abra a aba **Lógica**, escolha a última pergunta (o email, do passo 4) e crie três regras, nesta ordem:

1. Se **Variável** `score` **é pelo menos** 6, **saltar para** Final `end_full`.
2. Se `score` **é pelo menos** 3, **saltar para** Final `end_base`.
3. **Sempre**, **saltar para** Final `end_self`.

A ordem importa. O editor avisa: as regras rodam em ordem quando alguém sai da pergunta, e vale o primeiro salto que coincide. Uma pontuação 7 cumpre as duas primeiras condições e fica com a primeira. A terceira, sem condições, pega todo o resto.

## Passo 4: o email antes do resultado

Deixe a pergunta de email **obrigatória** e por último, logo antes de o final aparecer. É a decisão de design mais discutível do quiz:

- **Email antes do resultado:** quase todo contato que você junta é de alguém que queria ver a própria recomendação. Mas parte das pessoas desiste nessa pergunta.
- **Resultado antes do email:** mais gente termina, mas o final encerra a resposta e não sobra onde pedir o contato.

A aba **Resumo** mostra o **Abandono** por pergunta: a parte das visitas que chegou a cada uma. É o número para decidir. Se 60% chegam à pergunta do email e só 30% respondem, teste um texto que explique para que ele serve, ou adicione a caixa de consentimento em **Campos ocultos, variáveis e consentimento**.

Respostas parciais (quem saiu no meio) só são guardadas se a pessoa aceitar enviá-las, então não conte com elas como lista de contatos.

## Passo 5: saber de onde veio cada resposta

No mesmo bloco avançado, em **Campos ocultos**, escreva `utm_source, utm_campaign`. Quando você compartilha o quiz com um link como `/f/seu-formulario?utm_source=newsletter&utm_campaign=dezembro`, cada resposta guarda esses valores sem que a pessoa os veja. Se você incorporar o quiz com a opção **Incorporar em linha**, o quadro repassa os parâmetros UTM da página.

## Passo 6: levar o contato ao CRM

Em **Ajustes**, seção **Integrações**, ative **Criar um contato no CRM a cada resposta** e escolha qual pergunta é o email e qual é o nome. Precisa do app [CRM](/products/crm) no workspace.

Duas regras que vale conhecer:

- Um email novo cria um contato. Se esse email já pertence a um contato, a resposta fica como uma nota separada marcada como não verificada e o contato não é alterado. Qualquer pessoa pode digitar o email de outra num formulário público.
- O contato recebe os campos que você mapeou. A pontuação e as outras respostas não são copiadas para o contato: ficam na resposta do Forms, no CSV exportado e no webhook.

Se quiser que a pontuação dispare algo (etiquetar, avisar vendas quando o final for `end_full`), use o gatilho **Forms: resposta enviada** no [Flow](/products/flow). O evento traz as respostas, os campos ocultos, as variáveis (é onde está `score`) e o final.

## Passo 7: publicar e medir

Clique em **Publicar** e em **Compartilhar** escolha como mostrar: link público, embed, iframe, botão com popup ou código QR. Para uma campanha com prazo, dá para encerrar o formulário por data ou por número de respostas.

O que olhar na primeira semana:

1. **Taxa de conclusão** (visitas que terminam em resposta). Se for baixa, encurte o quiz.
2. **Abandono por pergunta.** Uma queda forte numa só pergunta aponta para ela, não para o quiz.
3. **Distribuição dos finais.** Se 90% caem em `end_self`, os cortes de pontuação não servem para o seu público. Mude o 6 e o 3 das regras, não as perguntas.

## Limites do Forms hoje

- Não há editor de fórmulas: as variáveis aceitam definir, somar, subtrair, multiplicar e dividir. Para um quiz de pontos basta.
- Os saltos só vão para a frente ou para um final, como na Typeform.
- Ainda não há testes A/B de duas versões do quiz, nem pagamentos dentro do formulário, nem domínio próprio para formulários. Também não há integrações nativas como Google Sheets nem app do Zapier: os caminhos são CSV, webhook assinado, API e Flow.
- Um formulário aceita até 20 finais, 150 perguntas e 20 regras por pergunta.

## Preço

O self-host custa $0 com o core AGPLv3 completo. Na zerosoft Cloud os assentos não são cobrados: você paga por uso. Com o quiz no seu próprio servidor, as respostas e os emails captados ficam no seu banco de dados, não no de um fornecedor de formulários. Para a comparação completa veja a [alternativa à Typeform](/compare/typeform-alternative), e se a sua dúvida for outra, a [pesquisa NPS com Forms](/blog/encuesta-nps-con-forms) usa as mesmas regras de lógica com outro objetivo.
