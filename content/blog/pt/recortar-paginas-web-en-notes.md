---
title: "Salvar páginas da web como notas: qual recorte usar e como montar sua pasta de pesquisa"
description: "Artigo, página inteira, seleção, marcador ou captura: quando cada recorte do Notes serve, o que ele realmente salva, os limites e uma rotina para o que você salva ser encontrado depois."
date: "2026-12-13"
author: "zerosoft"
tags: ["notes", "evernote", "guia"]
---

Salvar uma página para ler depois é o hábito de anotação mais comum e o que pior termina. Acumulam-se cem links numa lista, metade já não abre e da outra metade ninguém lembra por que foi salva. O Evernote construiu boa parte da sua fama em cima do recorte web: o [guia rápido do Web Clipper](https://help.evernote.com/hc/articles/209125877) descreve tipos de recorte como artigo, artigo simplificado, captura de tela, seleção e marcador.

A ferramenta importa menos do que a decisão que você toma a cada vez: qual parte da página vale guardar. Este post propõe uma regra para decidir e mostra como ela funciona no Notes, o app de notas da zerosoft.

## Primeiro, para que você está salvando

Antes de apertar o botão, responda uma pergunta: preciso do conteúdo ou só do caminho até ele?

- **Preciso do conteúdo.** Um dado, uma tabela de preços, uma receita, um argumento que vou citar. Se a página mudar ou sumir, você perde. Salve o texto.
- **Preciso do caminho.** Uma ferramenta que talvez eu teste, uma página de documentação que consulto sempre. O link basta.
- **Preciso de um parágrafo.** O resto da página é ruído. Salve só isso.
- **Preciso ver como estava.** Um design, um preço numa tela, um erro. Salve uma imagem.

Cada resposta corresponde a um modo de recorte do Notes.

## Os cinco modos e quando usar cada um

O Notes oferece cinco e, no formulário de recorte, cada um traz uma linha que explica o que salva.

1. **Artigo.** Fica com o texto principal e as imagens, e deixa de fora menus, colunas laterais e rodapé. É o modo padrão quando você não marcou nada. Use para leituras longas, posts e documentação.
2. **Página inteira.** Converte tudo o que há na página em texto e imagens. Serve para páginas de produto ou tabelas de preços, onde o importante está justamente nas margens que o modo artigo corta.
3. **Seleção.** Salva só o texto que você marcou. Se você selecionou algo antes de abrir o recorte, este modo já começa escolhido. O limite é de 8.000 caracteres.
4. **Marcador.** Só o link, com o título da página. Substitui a sua lista de "ler depois".
5. **Captura.** O navegador deixa você escolher uma aba ou janela, e o Notes salva o que ela mostra como imagem. Depende de o seu navegador permitir compartilhar a tela; se não permitir, a opção não aparece.

Uma regra prática: se na primeira leitura você não marcou nada, salve como marcador. Se marcou algo, salve a seleção. Artigo e página inteira ficam para o que você vai usar como fonte.

## Como instalar

O Notes recorta com um bookmarklet, um favorito do navegador que roda na página que você está vendo. Não há extensão para instalar.

1. No Notes, abra **Recortar páginas**. Aparece no estado vazio e nos ajustes.
2. Arraste o botão **Salvar no Notes** para a barra de favoritos. Se não vir a barra, mostre-a com Cmd+Shift+B (Ctrl+Shift+B no Windows).
3. Se não conseguir arrastar, crie um favorito novo e cole como endereço o código que a tela mostra.
4. Em qualquer página, clique no favorito. Abre uma janela pequena com o título, o link e os modos. Você revisa e salva com Cmd+Enter.

Como o bookmarklet envia a página como você a vê no navegador, ele também funciona em páginas que exigem login. Essa é uma diferença real em relação a um recorte que baixa a página a partir de um servidor: o servidor não tem a sua sessão. Quando o HTML da página não chega, o Notes tenta baixá-la por conta própria e, se falhar, avisa e sugere abrir a página e usar o bookmarklet, ou salvá-la como marcador.

No celular, se você instalou a zerosoft como app, a opção Compartilhar de outros apps envia um link ao Notes e abre o mesmo formulário.

## O que fica salvo

Cada recorte cria uma nota com o título da página, o link da fonte no topo e a etiqueta `clip`. Alguns limites que convém conhecer:

- As imagens são copiadas para a nota, até **12 por recorte** e de até 5 MB cada. As que não puderem ser baixadas ficam como link.
- O HTML que o recorte processa tem limite de 2 MB, e a nota resultante, de 800 blocos.
- Tabelas complexas, vídeos incorporados e conteúdo montado por scripts depois do carregamento podem ficar incompletos. Se faltar algo importante, tente o modo página inteira ou a captura.
- O recorte não guarda o design da página. Guarda o conteúdo como blocos editáveis.
- Ainda não há extensão de navegador nem um modo "artigo simplificado" além do artigo.

Nada é salvo só por abrir a tela de recorte: a nota é criada quando você confirma.

## Uma rotina para encontrar o que salvou

Salvar é metade do trabalho. Estes hábitos fazem a outra metade:

1. **Dê nome ao que você vai procurar.** O título que a página traz raramente diz por que ela importa para você. Antes de salvar, acrescente uma palavra sua: "Preços Calendly 2026" em vez de "Pricing".
2. **Uma linha de por quê.** No topo do recorte, escreva uma frase: "Para decidir o plano do escritório". Daqui a seis meses é a única coisa que você vai ler.
3. **Revisão semanal.** Filtre pela etiqueta `clip`. Cada nota termina em um de três destinos: movida para o seu caderno com as etiquetas do seu sistema, transformada em tarefa ou apagada. A nota que ninguém moveu em duas semanas provavelmente não importava.
4. **Busque antes de recortar.** A busca do Notes olha todo o texto, então um recorte em modo artigo é encontrado por qualquer frase da página, não só pelo título. É isso que torna útil salvar o conteúdo e não só o link. O sistema de [cadernos e etiquetas](/blog/organizar-notas-libretas-y-etiquetas) que montamos antes serve de destino para o que sobrevive à revisão.

## Seus recortes são seus

Um arquivo de recortes cresce por anos, e é aí que importa onde ele mora. No Notes você pode exportar tudo para ENEX, o formato do Evernote que Apple Notes, Bear, Joplin e Obsidian também leem, ou para HTML. Se um dia trocar de ferramenta, os recortes vão com você, com as imagens dentro enquanto couberem no limite do arquivo.

O Notes roda na zerosoft Cloud, onde os assentos não são cobrados, ou no seu próprio servidor com o core AGPLv3 a $0. Se você vem do Evernote, [migrar do Evernote para o Notes](/blog/migrar-de-evernote-a-notes) cobre como trazer as notas que já tem, recortes antigos incluídos.

## Teste hoje

Abra o [Notes](/products/notes), instale o bookmarklet e salve três páginas que você tem abertas em abas: uma como marcador, uma como seleção e uma como artigo. Amanhã, busque uma frase do artigo. Assim você descobre se o hábito funciona para você.
