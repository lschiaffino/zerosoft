---
title: "Modelos de grupo de WhatsApp: um grupo por cliente sem montar na mão"
description: "Como parar de criar grupos de clientes de memória. Um modelo com membros fixos, nome com variáveis e mensagem de boas-vindas, mais um CSV para criar até 50 grupos de uma vez. O que o Lines, a caixa open source da zerosoft, faz hoje e o que ainda falta testar."
date: "2026-12-09"
author: "zerosoft"
tags: ["lines", "periskope", "whatsapp", "onboarding"]
---

Todo cliente novo traz o mesmo ritual. Você cria o grupo, dá um nome que não segue critério nenhum, adiciona os três colegas (esquece um), escreve a saudação de sempre e, uma semana depois, descobre que o grupo da conta anterior tinha outro nome e ninguém o acha na busca.

O Periskope, que vende uma caixa de entrada para WhatsApp, tem [um guia sobre modelos de criação de grupos](https://periskope.app/blog/whatsapp-group-creation-templates) que parte do mesmo incômodo. Aqui vai a nossa abordagem, com o modelo do Lines, a caixa de WhatsApp da zerosoft (AGPL, self-host por $0 ou zerosoft Cloud). Tudo o que segue vem de como o código funciona hoje.

## O que fixar em um modelo

Um modelo guarda o que se repete em todos os seus grupos e deixa como variável o que muda. Antes de abrir qualquer tela, anote quatro decisões:

1. **Quem está sempre.** Sua equipe de contas, a pessoa de plantão, um número da empresa para avisos. Quem não muda por cliente.
2. **Quem é admin.** Só quem vai moderar ou adicionar gente. Quanto menos admins, menos grupos quebrados sem querer.
3. **Como se chama.** Um padrão fixo com uma parte variável.
4. **O que se diz ao entrar.** A primeira mensagem, que na prática é a página de boas-vindas do cliente.

## Modelo 1: onboarding de cliente

Estes são os campos no Lines, com valores de exemplo:

- **Nome do modelo:** Onboarding de clientes
- **Nome do grupo:** `{{empresa}} · Suporte`
- **Descrição:** `Canal de suporte de {{empresa}}. Horário: segunda a sexta, das 9 às 18.`
- **Membros fixos:** um telefone por linha, com código do país (sua equipe)
- **Admins:** quem lidera a conta e o substituto
- **Boas-vindas:** `Olá, equipe da {{empresa}}, este é o grupo de suporte de vocês. Escrevam aqui qualquer pedido: vemos no mesmo dia.`

As variáveis vão entre chaves duplas. Três se preenchem sozinhas: `{{date}}` (data, AAAA-MM-DD), `{{month}}` (AAAA-MM) e `{{year}}`. Qualquer outra variável é obrigatória: se faltar, o Lines não cria o grupo e pede para completar.

Um detalhe que evita erro: se você marca alguém como admin e essa pessoa não estava entre os membros, o Lines a adiciona como membro. Não precisa cadastrar duas vezes.

## Modelo 2: grupo de projeto com data

Para agências e estúdios que abrem um grupo por projeto, a data no nome organiza a busca do WhatsApp sem que ninguém precise lembrar:

- **Nome do grupo:** `{{cliente}} · {{projeto}} · {{month}}`
- **Descrição:** `Projeto {{projeto}}. Entregas e dúvidas, tudo aqui. Criado em {{date}}.`
- **Boas-vindas:** `Começamos {{projeto}}. Aqui vocês veem as entregas e podem perguntar o que precisarem.`

O nome do grupo tem limite de 100 caracteres, a descrição de 2000 e as boas-vindas de 4000. Se o nome com as variáveis preenchidas passar, é cortado em 100.

## Configurações que o modelo aplica por você

Além de membros e texto, o modelo guarda três configurações do grupo:

- **Só admins escrevem** (modo avisos). Útil para um grupo de novidades do produto, em que os clientes leem e respondem por outro canal.
- **Só admins editam** os dados do grupo (nome e descrição), para ninguém mudar o nome que você cuidou.
- **Mensagens temporárias:** desativadas, 24 horas, 7 dias ou 90 dias. Faz sentido com clientes que têm dados sensíveis; em suporte com histórico, deixe desligado.

Também dá para atribuir etiquetas do Lines, assim o grupo novo já entra classificado (por exemplo "onboarding" ou "plano Pro") e aparece nos filtros desde o primeiro dia.

## Criar 30 grupos com um CSV

Se você está migrando clientes de outro sistema ou abrindo uma turma, use o modo "Vários a partir de um CSV". O arquivo tem uma coluna por variável do modelo, mais uma coluna opcional `participants` com telefones extras daquela linha, separados por vírgula, espaço ou ponto e vírgula:

```csv
empresa,participants
Têxtil Norte,+5491155550101
Padaria Lola,"+5491155550102, +5491155550103"
Estúdio Vera,
```

Com o modelo 1, isso cria três grupos: "Têxtil Norte · Suporte", "Padaria Lola · Suporte" e "Estúdio Vera · Suporte", cada um com sua equipe fixa mais os participantes da linha. Antes de criar, há uma prévia com nome, descrição e quantidade de membros de cada grupo. Linhas com variável vazia ou telefone inválido são marcadas com o número da linha. O máximo é 50 grupos por carga, então uma turma maior se divide em vários arquivos.

Depois de criar, a mensagem de boas-vindas sai do número conectado, com as variáveis de cada linha.

## O que ainda não foi testado

Vale dizer com clareza: a criação de grupos e os modelos foram testados contra um provedor simulado, não com WhatsApp real. O recurso existe e dá para usar, mas até passarmos por um número real ele aparece como parcial na nossa [tabela de paridade com o Periskope](/pt/products/lines). Teste o modelo primeiro com um grupo de duas pessoas suas antes de lançar um CSV de 50 linhas. Vá devagar: como qualquer ferramenta que usa o WhatsApp por QR, depende de como o WhatsApp trata essa conexão.

Há também um limite da plataforma: números da Cloud API oficial não criam grupos nem administram membros, então os modelos funcionam com um número conectado por QR.

## Por que na sua própria caixa

Com um modelo numa ferramenta fechada, o padrão de nomes e a lista de membros vivem na conta de outra pessoa. No Lines, os modelos são linhas do seu banco: com self-host ficam no seu servidor e você os exporta junto com o resto dos dados. E como o Lines compartilha a suíte, uma mensagem desses grupos vira um ticket com prazo ou uma tarefa a partir da mesma conversa, sem copiar nada para outra ferramenta.

## Lista para começar

1. Escolha um tipo de grupo (cliente novo) e escreva as quatro decisões.
2. Crie o modelo no Lines, na seção Modelos.
3. Teste com um único grupo e duas pessoas suas.
4. Confira nome, boas-vindas e configurações pelo celular.
5. Só então carregue o CSV.
