---
title: "Substituir o Firebase Dynamic Links por deep links diferidos no Link"
description: "Como fazer um link curto abrir seu app na tela certa, mesmo quando a pessoa ainda não instalou: configuração no Link, a chamada do app na primeira abertura e os limites reais."
date: "2026-12-24"
author: "zerosoft"
tags: ["link", "deep links", "apps mobile"]
---

Se o seu app mobile usava o Firebase Dynamic Links, você já sabe como isso termina: o Google [anunciou o encerramento](https://firebase.google.com/support/dynamic-links-faq) e os links que você distribuiu deixam de funcionar. O que mais faz falta não é o link curto, que qualquer encurtador resolve. É o comportamento diferido: alguém toca no link sem ter o app, vai à loja, instala e, na primeira abertura, cai na tela do produto que tocou e não na home.

Este post monta esse fluxo no Link, o encurtador da zerosoft, e diz o que ele cobre e o que não cobre.

## Os três casos que o link precisa resolver

Um link de app encontra três situações diferentes:

1. **O app está instalado.** O link precisa abri-lo na tela certa.
2. **O app não está instalado.** O link precisa mandar a pessoa para a loja (ou para a web).
3. **O app é instalado depois do toque.** Na primeira abertura, o app precisa descobrir qual link o trouxe.

Os dois primeiros se configuram no link. O terceiro exige uma chamada do seu app, e é o que o SDK do Firebase fazia antes.

## Passo 1: colocar o app no link

Abra o link, vá em **Roteamento** e preencha a seção **Deep links**:

- **URL do app no iOS**, por exemplo `meuapp://produto/42`, ou um universal link `https`.
- **URL do app no Android**, com o mesmo critério.
- **Fallback** para cada plataforma: a página do seu app na loja, ou uma página web.

O comportamento depende do que você carregar:

- **Com um esquema próprio (`meuapp://`)**, o Link responde com uma página mínima que tenta abrir o app. Se nada acontecer em pouco tempo (a página não é ocultada porque o app não abriu), manda o visitante para o fallback. Sem fallback definido, usa o destino web do link.
- **Com um universal link ou app link `https`**, o Link redireciona para essa URL e deixa o sistema operacional decidir entre o app e o navegador. Nesse caso não há fallback do Link: seu site resolve.

O deep link tem prioridade sobre as regras web na sua plataforma. Um iPhone com deep link de iOS configurado nunca chega às regras por país. A ordem completa, com regras e teste A/B, está em [um link com vários destinos](/blog/un-link-varios-destinos-pais-dispositivo-ab).

Um aviso de escopo: o Link não gera nem serve os arquivos `apple-app-site-association` e `assetlinks.json`. Se você usa universal links ou app links, esses arquivos ficam no domínio que os declara, e você os configura.

## Passo 2: a publishable key

Para o caso diferido, o app precisa identificar o seu workspace. Em **Conversões** no Link há uma **publishable key** (começa com `zs_pk_`). Ela vai dentro do app, não é uma API key e só serve para essa consulta. Se vazar ou você quiser trocar, **Trocar key** a substitui e a anterior para de funcionar na hora, então é preciso publicar uma versão nova do app com a nova key.

## Passo 3: perguntar na primeira abertura

Na primeira abertura, seu app faz um POST:

```
POST https://zerosoft.ai/api/v1/links/track/open
Authorization: Bearer zs_pk_...
Content-Type: application/json

{ "platform": "ios", "domain": "go.suaempresa.com" }
```

`platform` é `ios` ou `android`. `domain` é opcional e limita a busca aos links desse domínio. Em uma instância self-host, a URL base é a da sua instância.

A resposta, quando há correspondência:

```json
{
  "matched": "deferred",
  "clickId": "Qh3k...",
  "link": {
    "id": "lnk_9f3ka2",
    "shortLink": "https://go.suaempresa.com/promo",
    "url": "https://suaempresa.com/produto/42",
    "deepLink": "meuapp://produto/42",
    "protected": false
  }
}
```

Com `deepLink` você abre a tela. Sem correspondência, a resposta é um 404 com `matched: null` e você mostra a home normal.

Se o app foi aberto por um universal link, envie esse link no campo `deepLink` do body e o Link o resolve direto (`matched: "deep_link"`), sem adivinhar.

## Como funciona a correspondência, e onde falha

Vale ser honesto aqui, porque qualquer solução diferida sem SDK de atribuição tem o mesmo limite. Quando alguém toca no link pelo celular, o Link guarda um hash do IP e da plataforma. Quando o app pergunta, o Link busca a visita mais recente com o mesmo hash e a entrega uma única vez.

O que isso implica:

- **Não guardamos o IP em claro.** É um hash com um sal do servidor, apagado depois de uma hora. A janela de correspondência é de 60 minutos.
- **É probabilística.** Se a pessoa toca no link no wifi e abre o app com dados móveis, o IP muda e não há correspondência. Se duas pessoas dividem a rede e tocam no link na mesma hora, o app pode receber a visita errada. Desenhe a tela de destino para que um erro custe pouco: abrir o produto errado é melhor que um erro, e a home é sempre uma saída segura.
- **Ela é consumida.** Cada correspondência é entregue uma vez.
- **Tem limites de uso.** A consulta é limitada por key e por IP, e keys inválidas são bloqueadas rápido.

Links arquivados, vencidos, bloqueados ou sem cliques disponíveis não devolvem nada. Um link com senha devolve só o link curto, sem destino nem deep link.

## Atribuição: o click id

Se o link tem o acompanhamento de conversões ativo, o redirect adiciona `zs_id=<click id>` à URL do app. A resposta de `track/open` também devolve esse `clickId`. Assim você guarda de qual clique veio a instalação e, quando a pessoa se cadastrar ou comprar, [atribui o lead ou a venda ao link](/blog/que-link-trae-clientes-leads-y-ventas-por-click).

## O que não fazemos

- **Não há SDK.** O Link não publica SDKs para iOS nem Android. A integração é a chamada HTTP acima, que qualquer cliente HTTP faz.
- **Sem atribuição de instalação pela loja.** Não usamos o referrer do Google Play nem identificadores de publicidade. É só a correspondência descrita acima.
- **Os links antigos do Firebase não migram sozinhos.** Os links que você já distribuiu em um domínio do Firebase dependem do Google. O que você pode fazer é criar os novos no Link com seu próprio domínio e [verificá-lo por DNS](/blog/dominios-propios-dns-paso-a-paso), para que a próxima mudança não dependa de ninguém.

## Checklist para testar

1. Crie um link com o deep link de iOS ou Android e um fallback para a loja.
2. Desinstale o app no celular de teste e toque no link pelo chat ou pelo navegador.
3. Instale o app (em teste, pelo TestFlight ou um APK) e abra na mesma rede.
4. Confira que `track/open` devolve `matched: "deferred"` e que a tela abre o produto.
5. Repita com o app já instalado para o caso 1, e com dados móveis para ver o caso sem correspondência.

Tudo isso roda no core AGPL, com seus dados no seu próprio banco. Se seus links vivem em um serviço que pode fechar, leia [o que acontece com seus links quando um encurtador fecha](/blog/que-pasa-con-tus-links-si-el-acortador-cierra).
