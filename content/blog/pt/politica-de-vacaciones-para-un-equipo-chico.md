---
title: "Política de férias para uma equipe pequena: quatro modelos e como configurá-los no People"
description: "Quatro modelos de política de férias e folgas para equipes de 5 a 30 pessoas, com os campos exatos para configurá-los no People: acúmulo, saldo transferido, limite, tempo de casa e aprovação."
date: "2026-12-15"
author: "zerosoft"
tags: ["people", "folgas", "rh"]
---

Quase toda equipe pequena começa com a política de férias na cabeça do fundador. Funciona até alguém perguntar quantos dias ainda tem, duas pessoas pedirem a mesma semana de janeiro, ou entrar a primeira pessoa de outro país com outros feriados. Aí é preciso algo escrito e um lugar onde os saldos se calculem sozinhos.

Este post traz quatro modelos de política que atendem a maioria das equipes de 5 a 30 pessoas e, para cada um, como configurá-lo no [People](/products/people). Os números são exemplos para copiar e ajustar. Os mínimos legais dependem do seu país: confira antes de fixar os dias.

## Antes de escolher um modelo: cinco decisões

Toda política responde às mesmas perguntas. Escreva-as antes de abrir qualquer ferramenta.

1. **Quantos dias por ano?** Um número por política, não uma faixa.
2. **Quando são acumulados?** Todos em 1º de janeiro, um pouco a cada mês, ou a cada período de pagamento.
3. **O que acontece com o que sobra?** Expira, é transferido inteiro ou é transferido até um máximo.
4. **Existe um teto de saldo?** Evita que alguém junte 60 dias e saia por dois meses.
5. **Quem aprova e com que antecedência?** O gestor direto é o mais simples. A antecedência mínima você combina por escrito, porque o People não a impõe.

Esse último ponto é real. O People verifica se o pedido não se sobrepõe a outro, se o saldo cobre e se o período tem dias úteis. Ele não bloqueia pedidos com pouca antecedência nem por quantas pessoas do mesmo time estão fora. Isso fica entre quem pede e quem aprova.

## Modelo 1: bolsa anual fixa

O mais comum. Todos têm 15 dias úteis por ano, creditados em 1º de janeiro, e o que sobra passa para o ano seguinte até um limite.

Em **Folgas**, nas configurações, crie uma política nova:

- Nome: `Férias`
- Tipo: Férias
- Acúmulo: Anual, em 1º de janeiro
- Dias por ano: 15
- Transferência até: 5
- Limite de saldo: vazio
- Permitir meio período: sim

Dois detalhes importantes. O primeiro ano é proporcional à data de admissão: quem entra em 1º de julho recebe cerca de metade. E a transferência vale no fechamento do ano: se alguém termina dezembro com 9 dias, 5 passam para o ano seguinte. O perfil avisa quantos dias vencem no fim do ano, para ninguém descobrir tarde.

## Modelo 2: mais dias com o tempo de casa

Para reter quem está há anos na equipe, sem criar uma política por pessoa. Base de 14 dias, subindo para 18 a partir do ano 3 e 21 a partir do ano 5.

A política é a mesma, com duas mudanças:

- Acúmulo: Mensal (assim o aumento aparece mês a mês, e não de uma vez)
- Dias por ano: 14
- Mais dias com o tempo de casa: `3=18, 5=21`

O campo se lê como "a partir do ano 3, 18 dias por ano". O People conta os anos desde a data de admissão do perfil, então ninguém precisa lembrar de aniversários: o acúmulo sobe naquele dia. Confira se as datas de admissão estão certas, porque tudo parte delas.

## Modelo 3: licença médica em política separada

Misturar dias de doença com férias pune quem adoece e distorce os saldos. Use uma segunda política:

- Nome: `Doença`
- Tipo: Doença
- Acúmulo: Anual, em 1º de janeiro
- Dias por ano: 10
- Transferência até: 0
- Permitir meio período: sim

Com a transferência em zero, o saldo volta a 10 em cada janeiro. Cada pedido escolhe sua política, então adoecer nunca toca nas férias. A aprovação vai para a mesma pessoa, e a folga aprovada aparece como "Fora até" no diretório sem mostrar o tipo: os colegas veem que alguém não está, não o motivo.

## Modelo 4: sem saldo, só registro

Algumas equipes preferem confiança a contadores: "tire o que precisar, avise e combine". Dá para operar assim no People, com um limite que dizemos claramente: hoje não existe uma política "ilimitada" com regras próprias, como um mínimo obrigatório de dias ou um teto por período. O que existe é uma política com acúmulo **Sem saldo (só registro)**.

Os pedidos continuam passando por aprovação e ficam registrados, mas o People não os compara com nenhum saldo. Serve para ter o calendário completo da equipe e ver quantos dias cada pessoa tirou. Não avisa se alguém está há dez meses sem descansar: isso você acompanha.

Um caso parecido é a bolsa manual: acúmulo **Manual, pelo RH**. Começa em zero, e o RH soma ou tira dias no perfil com data e nota, por exemplo "+1 dia pelo plantão de 24/12". Fica um histórico de quem fez cada ajuste, e a pessoa o vê. Útil para dias de compensação.

## Feriados e países

Os pedidos descontam só dias úteis: sábados, domingos e feriados do país da pessoa não contam. O People traz feriados nacionais de Argentina, Brasil, México, Estados Unidos, Espanha e Colômbia, e você pode somar os seus (aniversário da empresa, uma emenda). Para outro país, os feriados são cadastrados à mão.

Se a equipe é distribuída, limite cada política por área, local, país ou tipo de contratação. Uma política sem limites vale para todos. Uma limitada a `Argentina` só aparece para pessoas com esse país no perfil, então você pode ter 15 dias para o time de Buenos Aires e 20 para o de Madri.

## O que acontece quando alguém pede dias

1. A pessoa escolhe a política e as datas. Com meio período habilitado, pode pedir a manhã ou a tarde de um único dia.
2. O People recusa o pedido se ele se sobrepõe a outro, não tem dias úteis ou excede o saldo.
3. O gestor direto recebe um aviso. Se não houver, o RH.
4. Ao aprovar, a agenda da pessoa no [Cal](/products/cal) é bloqueada nesses dias, para ninguém marcar reunião enquanto ela está fora, e o evento `people.timeoff.approved` é disparado para usar no [Flow](/products/flow).
5. Se os planos mudam, o pedido é editado ou cancelado antes de terminar. Um pedido aprovado que é editado volta para aprovação e libera a agenda até ser aprovado de novo.

Também dá para consultar um saldo futuro: escolha uma data até dois anos à frente e veja quanto cada pessoa terá nesse dia, com o acumulado, a transferência e o que já foi aprovado. Responde a "se eu tirar setembro, eu chego lá?".

## Modelo para colar na sua wiki

Copie isto em um doc no [Docs](/products/docs) e complete os colchetes:

```
Férias: [15] dias úteis por ano, creditados em 1º de janeiro.
Tempo de casa: [18] dias a partir do ano [3], [21] a partir do ano [5].
Transferência: até [5] dias para o ano seguinte. O excedente expira.
Pedidos: pelo People, com [15] dias de antecedência para períodos acima de 5 dias.
Aprovação: seu gestor direto. Em caso de conflito, vale o primeiro pedido.
Doença: [10] dias por ano, sem transferência, avisar no mesmo dia.
Feriados: os nacionais do seu país mais [os da empresa].
```

O People também permite criar um manual de políticas no Docs e pedir que cada pessoa o leia, com confirmação de leitura, para que a política escrita e a configurada não se separem.

## O que ainda falta

O People não processa folha de pagamento, não tem licenças regionais especiais com regras legais próprias e não sincroniza ausências com um sistema de folha. O status de cada linha está na tabela de paridade da página do [People](/products/people).

O que ele cobre basta para tirar a política da memória de uma pessoa: regras escritas, saldos que se calculam sozinhos e um calendário de quem está fora. Você pode testar o People no zerosoft Cloud ou rodá-lo no seu próprio servidor.
