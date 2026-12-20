---
title: "Pesquisa CSAT no Forms: modelo, conta e o que fazer com ela"
description: "Como montar uma pesquisa de satisfação do cliente (CSAT) no Forms com o modelo pronto, calcular a porcentagem de satisfeitos e agir sobre as notas baixas."
date: "2026-12-20"
author: "zerosoft"
tags: ["forms", "typeform", "guia"]
---

CSAT é a sigla de customer satisfaction score. Logo depois de uma compra ou de uma conversa com o suporte, você pergunta ao cliente quão satisfeito ele ficou. A pergunta é curta de propósito: mede um momento específico, não a relação inteira com o seu produto.

A Typeform publica [um modelo de pesquisa de satisfação](https://www.typeform.com/templates/customer-satisfaction) que usa a conta mais difundida: contar as respostas 4 e 5 numa escala de 5, dividir pelo total e multiplicar por 100. Esta é a versão para o Forms, o app de formulários da zerosoft, com uma diferença prática: o Forms mostra a média e a distribuição, e a porcentagem de satisfeitos você tira em um minuto a partir desse mesmo resumo.

## CSAT, NPS e por que separá-los

O [NPS](/blog/encuesta-nps-con-forms) pergunta se você recomendaria o produto. Mede lealdade, e a resposta acompanha o humor geral sobre a marca. O CSAT pergunta sobre uma interação concreta: a entrega de ontem, o ticket de hoje, a aula de sábado.

Use CSAT quando quiser saber se algo específico deu certo. Use NPS para um retrato trimestral da relação. Se for mandar só uma, comece pelo CSAT: chega mais perto do fato e as respostas falam de coisas que dá para corrigir esta semana.

## Passo 1: crie o formulário a partir do modelo

No Forms escolha **Novo formulário** e, em **Começar por**, o modelo **Satisfação do cliente**. Dê um nome, escolha o idioma e clique em **Criar formulário**. Este modelo não usa lógica, então a chave **Com lógica** não muda nada.

Ele vem com três perguntas:

1. **Avaliação geral**, obrigatória: "Qual sua satisfação geral?", numa avaliação de 1 a 5.
2. **Uma grade** (tipo Matriz): "Avalie cada parte do serviço", com três linhas, Velocidade, Simpatia e Solução, e três colunas, Ruim, Ok e Ótimo.
3. **Um texto longo** opcional: "O que poderíamos melhorar?".

Com três perguntas dá para responder em menos de um minuto. Cada pergunta a mais custa respostas na seguinte.

## Passo 2: troque as linhas pelo que você realmente avalia

As linhas de exemplo (velocidade, simpatia, solução) servem para suporte. Para outros casos, na aba **Perguntas** abra a matriz e substitua:

- **Uma loja:** envio, embalagem, produto conforme descrito.
- **Uma oficina ou curso:** conteúdo, ritmo, materiais.
- **Uma agência ou estúdio:** comunicação, prazos, resultado final.

Três linhas é um bom teto. Com seis, as pessoas respondem no piloto automático e todas as linhas acabam com a mesma coluna marcada.

A avaliação geral aceita de 3 a 10 passos. Fique com 5: é a escala que a conta acima usa e a que todo mundo entende sem ler instruções.

## Passo 3: saiba a que venda ou ticket cada nota pertence

Uma nota solta, sem contexto, é difícil de acionar. Para ligá-la a algo, em **Campos ocultos** na aba **Perguntas** escreva, separados por vírgula, os nomes que quer receber, por exemplo `ticket,agente`. Depois envie o link com esses valores:

`/f/satisfacao?ticket=1482&agente=marta`

Cada resposta guarda `ticket` e `agente` junto ao que a pessoa respondeu, e eles aparecem no CSV e no webhook. Se o formulário sai num email de ticket encerrado, monte esse link com a variável da sua ferramenta de suporte. Assim a nota de 2 estrelas chega com o número do ticket ao lado.

## Passo 4: a conta, com um exemplo inventado

Abra a aba **Resumo**. Para a avaliação geral você vê quantas respostas cada valor de 1 a 5 teve e uma linha de **Média**. O cálculo usa as respostas completas.

Exemplo inventado para ver a mecânica, com 40 respostas:

| Estrelas | Respostas |
|---|---|
| 1 | 2 |
| 2 | 2 |
| 3 | 6 |
| 4 | 14 |
| 5 | 16 |

A média dá 4,0, o que soa bem. O CSAT usa as respostas 4 e 5: 14 + 16 = 30 de 40, ou seja, 75%. Sobram 10 pessoas, uma em cada quatro, que deram 3 ou menos. A média as esconde e a porcentagem não.

Acostume-se a anotar os dois números e a quantidade de respostas. Com 20 respostas, uma única nota baixa mexe 5 pontos no CSAT. Com tão poucas respostas, essa diferença é ruído e não uma mudança de qualidade.

A matriz é resumida à parte: para cada linha você vê quantos marcaram Ruim, Ok e Ótimo. Se Velocidade tem a maioria em Ruim e Simpatia em Ótimo, você sabe onde investir.

## Passo 5: leia as notas baixas uma a uma

Na aba **Respostas** você pode filtrar por intervalo de datas e usar **Filtrar por pergunta** com **A resposta contém** para ver um valor específico. Uma rotina que funciona em equipes pequenas:

1. Uma vez por semana, filtre as respostas da semana.
2. Leia as que têm 1 ou 2 e o comentário de **O que poderíamos melhorar?**.
3. Anote o motivo de cada uma numa linha. Se o mesmo motivo aparecer três vezes, é tarefa para o quadro.
4. Se você incluiu uma pergunta de email (o modelo não traz), responda a quem a deixou. Uma resposta rápida mostra que alguém leu a nota.

Para não depender de lembrar, em **Ajustes**, **Notificações** você pode avisar pessoas do workspace ou enviar email para até 10 endereços a cada resposta. E como cada envio dispara `forms.response.submitted` no Flow, dá para montar um fluxo que cria uma tarefa quando a avaliação for 2 ou menos.

O botão **Exportar CSV** das respostas leva tudo para uma planilha, se você preferir cruzar com vendas ou tickets.

## Quando enviar

- **Suporte:** ao encerrar o ticket, não ao abri-lo. Um email automático com o link, uma hora depois.
- **Compras:** alguns dias depois da entrega, quando o produto já foi usado.
- **Serviços e oficinas:** no mesmo dia, com a lembrança fresca. Você também pode mostrar o QR da aba **Compartilhar** no fim do evento.

Não envie junto com o NPS. Duas pesquisas seguidas derrubam a taxa de resposta das duas.

## O que ainda não faz

O Forms não calcula sozinho a porcentagem de satisfeitos: o Resumo mostra distribuição e média, e o CSAT sai da conta acima. Também não há testes A/B, etiquetas nas respostas nem integração nativa com o Google Sheets (para isso existem o CSV, o webhook e o Flow). Os saltos de lógica só vão para a frente.

## Custo

Self-host a $0 com AGPLv3, com todas as funções do Forms. No zerosoft Cloud há um plano gratuito para começar e depois você paga por uso; os assentos não são cobrados, então incluir alguém do suporte para ler respostas não muda a fatura. Mais detalhes em [Forms](/products/forms) e na [alternativa ao Typeform](/compare/typeform-alternative).
