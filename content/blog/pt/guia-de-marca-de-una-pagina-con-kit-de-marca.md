---
title: "Guia de marca de uma página e kit de marca no Design"
description: "Como escrever um guia de marca de uma página para uma equipe pequena e carregá-lo como kit de marca no Design: cores, fontes, logos e modelos do workspace."
date: "2026-12-04"
author: "zerosoft"
tags: ["design", "canva", "guia"]
---

Uma equipe de cinco pessoas não precisa de um manual de marca de quarenta páginas. Precisa que o post de Instagram de segunda e a apresentação de quinta pareçam da mesma empresa, feitos por quem tiver tempo naquele dia. Isso se resolve com um guia de uma página e um lugar onde morem as cores, as fontes e os logos.

O Canva explica bem o conceito em [seu guia para montar um kit de marca](https://www.canva.com/learn/how-to-build-a-brand-kit/) e na [central de ajuda](https://www.canva.com/en_gb/help/brand-kit-best-practices/), onde informa que os kits de marca estão disponíveis nos planos pagos e de organizações. Este post pega o mesmo problema e o resolve com o que o kit de marca do Design faz hoje: o que decidir, como escrever e como carregar para que o resto da equipe use sem perguntar nada para você.

Um aviso honesto: o Design ainda aparece como "em breve" no site. O que conto aqui é o que existe hoje no código do app, não uma promessa.

## O que entra em um guia de uma página

Uma página basta se cada linha responde a uma pergunta que alguém faria de verdade às seis da tarde, com um design pela metade.

**Cores.** Escolha de quatro a seis. Uma cor principal, uma de apoio, um fundo claro, um texto escuro e, se precisar, uma cor de alerta. Anote o valor hexadecimal de cada uma (por exemplo `#00a5c8`) e para que serve. Se duas cores cumprem a mesma função, uma sobra.

**Fontes.** Uma para títulos, uma para subtítulos e uma para o corpo. Muitas marcas pequenas usam a mesma fonte nas três e variam só o peso. É uma decisão válida e simplifica tudo.

**Logos.** A versão principal, uma versão para fundo escuro e um ícone quadrado. Escreva o espaço mínimo ao redor (por exemplo, a altura da letra inicial) e um tamanho mínimo em pixels.

**Proporções e margens.** Uma margem fixa para todos os formatos (8% do lado menor funciona bem) e uma regra de alinhamento: tudo à esquerda ou tudo centralizado, sem misturar.

**Tom dos textos.** Duas ou três frases de exemplo e uma lista curta de palavras que você não usa. Esta parte não vive no Design: o kit guarda cores, fontes e logos e ainda não tem um campo para o tom. Guarde em uma página do [Docs](/products/docs) e linke a partir do guia.

## Um exemplo completo

Imagine uma agência de três pessoas chamada Almacén Norte. O guia inteiro cabe nisto:

```
Cores
  Principal  #00a5c8  botões, títulos de destaque
  Apoio      #0b3c4a  fundos escuros
  Fundo      #f5f7f8  páginas claras
  Texto      #1a1a1a  parágrafos
  Alerta     #e5484d  só para erros e avisos

Fontes
  Título     Montserrat, peso forte
  Subtítulo  Montserrat, peso médio
  Corpo      Inter

Logos
  Principal (fundo claro), versão branca (fundo escuro), ícone quadrado
  Espaço mínimo: a altura do "A"
  Tamanho mínimo: 120 px de largura

Margens
  8% do lado menor, tudo alinhado à esquerda
```

Verifique o contraste antes de fechar a paleta: o texto sobre a cor de fundo precisa ser legível em um celular sob o sol. Uma referência de uso geral é uma relação de contraste de pelo menos 4,5 para 1 em texto normal, segundo as diretrizes WCAG. Qualquer buscador mostra medidores de contraste.

## Carregando no kit de marca do Design

Com o guia escrito, carregar é rápido. O kit é um por workspace: owners e admins editam, e todos os outros aplicam pelo editor.

1. Abra o Design e entre em **Kit de marca**.
2. Em **Cores**, escolha cada valor e clique em **Adicionar cor**. Cabem até 24, embora seu guia deva usar bem menos.
3. Em **Fontes**, escolha uma fonte para Título, outra para Subtítulo e outra para Corpo. Há 12 disponíveis (Inter, Montserrat, Playfair Display, Lora, Oswald, Caveat, Bebas Neue, DM Serif Display, Space Grotesk, IBM Plex Mono, Georgia e Arial). Ainda não dá para enviar fontes próprias: se sua marca usa uma tipografia paga, hoje você precisa escolher a mais parecida dessa lista.
4. Em **Logos**, envie seus arquivos. Aceitam PNG, JPG, GIF e WebP de até 4 MB, e cabem até 12.
5. Clique em **Salvar**.

Para a versão do logo sobre fundo escuro ficar boa, envie-a como PNG com fundo transparente.

## Como o resto da equipe usa

O kit funciona quando usá-lo é mais rápido do que ignorá-lo. No editor, a aba **Marca** mostra os três blocos:

- Um clique em uma cor a aplica ao que estiver selecionado.
- Um clique em uma fonte adiciona um texto com essa fonte. Além disso, o texto que você adiciona pelo painel Texto já usa as fontes do kit.
- Um clique em um logo o insere na página.

Ninguém precisa procurar o hexadecimal em um chat de dois meses atrás. E se você mudar o kit, os designs novos saem com os valores novos; os que já existem não são reescritos sozinhos, então os antigos precisam de revisão manual.

## Modelos do workspace: a outra metade do guia

Um kit evita erros de cor e tipografia. A composição (onde vai o logo, que tamanho tem o título) se fixa com modelos. O Design traz 20 modelos próprios, feitos de formas, texto e ícones e sem fotos de banco, e qualquer design pode ser salvo com **Salvar como modelo do workspace**.

Um bom começo para uma equipe pequena são quatro modelos:

1. Post do Instagram (1080×1080).
2. Story do Instagram (1080×1920).
3. Post do LinkedIn (1200×627).
4. Apresentação 16:9 (1920×1080).

Monte cada um com o logo, as margens e um título de exemplo, e salve como modelo do workspace. Quem precisar de um post parte dali. Se mais tarde você passar um design para outro tamanho, o Design escala e centraliza o conteúdo, mas não o reorganiza de forma inteligente, então convém ter um modelo por formato em vez de depender do redimensionamento.

## O que ainda não faz

Para não prometer demais, isto é o que falta hoje no kit e no Design:

- Não há campo de tom de voz nem sugestões de textos da marca.
- O kit não é montado lendo seu site ou um PDF. Ele é preenchido à mão.
- Não dá para enviar fontes próprias.
- Não há exportação em SVG. Saem PNG, JPG e PNG transparente em 1x, 2x ou 3x, e PDF em que cada página é uma imagem, sem texto selecionável e sem marcas de corte para gráfica.
- Não há biblioteca de fotos de banco, de propósito: sua equipe envia as próprias imagens.

Se a sua marca depende disso, o Canva ainda é mais completo nesses pontos. Se a sua marca cabe em uma paleta, três fontes e alguns logos, o kit do Design basta.

## Quanto custa e onde ficam seus arquivos

O Design faz parte da suíte zerosoft, que é AGPLv3: você pode [hospedar por conta própria](/blog/self-hosting-con-docker-paso-a-paso) por $0 e os logos e designs ficam na sua infraestrutura. No zerosoft Cloud não se cobram assentos, então incluir mais uma pessoa na equipe de design não muda a conta. Se você vem do Canva, veja a [comparação](/compare/zerosoft-vs-canva) com as linhas de paridade uma a uma.

## Lista para fechar

- Quatro a seis cores com função e hexadecimal.
- Três fontes escolhidas entre as 12 disponíveis.
- Logo principal, versão para fundo escuro e ícone.
- Uma regra de margens e uma de alinhamento.
- Quatro modelos salvos no workspace.
- Uma página do Docs com o tom, linkada a partir do guia.

Com isso, o próximo design pode ser feito por qualquer pessoa da equipe, e vai se parecer com os anteriores.
