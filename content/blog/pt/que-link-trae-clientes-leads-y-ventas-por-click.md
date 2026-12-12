---
title: "Qual link traz clientes: leads e vendas por clique no Link"
description: "Como saber qual link curto termina em um cadastro e em dinheiro: click id, cookie no seu domínio, duas chamadas de API e a conexão com o Stripe, com o código real do Link."
date: "2026-12-12"
author: "zerosoft"
tags: ["link", "conversões", "analytics"]
---

Um link teve 800 cliques neste mês. Quantos se cadastraram? Quantos pagaram? Cliques respondem "viram?". Para decidir onde colocar o próximo real de anúncio ou a próxima hora de trabalho, é preciso saber qual link trouxe quem. Isso se chama atribuição, e no Link ela se monta com três peças pequenas que você consegue ler inteiras.

O Dub, o concorrente com quem nos comparamos, [recomenda no guia de UTMs](https://dub.co/blog/utm-guide) medir conversões com cookies próprios e eventos do servidor, porque as UTMs podem sobrescrever a origem original quando usadas em links internos. Concordamos com o diagnóstico. Este post conta como resolvemos isso, com passos que você pode copiar.

## O caminho em quatro saltos

1. **Clique.** Alguém abre `go.suaempresa.com/promo`. O Link gera um click id aleatório e o adiciona ao destino como `?zs_id=<id>`.
2. **Chegada.** Seu site recebe a visita com esse parâmetro. Um script de uma linha guarda o valor por 90 dias em um cookie do seu próprio domínio.
3. **Lead.** Quando essa pessoa se cadastra, seu servidor lê o cookie e o envia ao Link junto com o id do cliente no seu sistema.
4. **Venda.** Quando ela paga, você informa o valor com o mesmo id de cliente. O Link atribui ao clique original e, portanto, ao link.

Nada disso envia algo do navegador dos seus visitantes para a zerosoft. O script apenas lê `zs_id` e guarda no seu domínio. Ele não envia nada à zerosoft e não coloca cookies de terceiros.

## Passo 1: ativar a medição no link

No formulário do link existe a opção **Medir leads e vendas**. Com ela ligada, cada visita leva seu click id ao destino. Os links sem ela continuam como sempre: sem parâmetro extra.

Dois avisos que o Link mostra e vale saber de antemão:

- Se o link usa **cloaking** (manter a URL curta na barra), o destino roda dentro de um iframe e os navegadores bloqueiam os cookies dele. Os leads e as vendas desse link não são atribuídos. Para medir conversões, use o redirecionamento normal.
- Se o seu destino reescreve ou descarta os parâmetros da URL antes de o script rodar, o click id se perde. Teste uma vez: abra o link e olhe a barra de endereços.

## Passo 2: colar o script no seu site

Em **Ajustes do Link, aba Conversões**, você vê a linha pronta para copiar:

```html
<script src="https://zerosoft.ai/link-tracking.js" defer></script>
```

Se você hospeda a zerosoft, use a URL da sua instância. O script verifica se a visita traz `zs_id`, valida que tenha de 16 a 32 caracteres alfanuméricos e o guarda em um cookie `zs_id` com `Max-Age` de 90 dias, `SameSite=Lax` e `Secure` quando a página usa HTTPS. No navegador, `window.zsLink.clickId()` devolve o valor.

Um detalhe de privacidade que fica por sua conta: esse cookie vive no seu site, então as regras de consentimento do seu país se aplicam ao seu aviso de cookies. Consulte o que elas exigem no seu caso.

## Passo 3: informar o lead pelo servidor

Crie uma API key com a permissão `links:write` em **Ajustes, API keys**. Depois, na hora do cadastro, envie o click id e o id do usuário:

```bash
curl -X POST https://zerosoft.ai/api/v1/links/track/lead \
  -H "Authorization: Bearer zs_…" -H "Content-Type: application/json" \
  -d '{"clickId":"<cookie zs_id>","eventName":"Sign up","customerExternalId":"user_123"}'
```

Em um handler real, o cookie viaja na requisição de cadastro, então você o lê no servidor:

```js
app.post('/signup', async (req, res) => {
  const user = await createUser(req.body);
  const clickId = req.cookies.zs_id;
  if (clickId) {
    await fetch('https://zerosoft.ai/api/v1/links/track/lead', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.ZS_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        clickId,
        eventName: 'Sign up',
        customerExternalId: user.id,
        customerEmail: user.email, // opcional
      }),
    });
  }
  res.redirect('/boas-vindas');
});
```

O que o código do Link garante, lido da implementação:

- **`customerExternalId` é obrigatório.** É o id da pessoa no seu sistema e é o que depois liga as vendas ao lead.
- **Repetir não duplica.** O mesmo cliente com o mesmo `eventName` devolve o lead existente (HTTP 200) em vez de criar outro (201). Você pode tentar de novo sem medo.
- **O primeiro clique fica com o crédito.** Se o mesmo cliente voltar por outro link, a atribuição continua com o primeiro.
- **O nome do evento é livre** (até 100 caracteres): "Sign up", "Demo request", "Trial started". Se você não informar, fica "Sign up".
- **Se o click id não existe no seu workspace**, a resposta é 404 `click_not_found`. Nada é contado e nada vaza de outro workspace.

## Passo 4: informar a venda

```bash
curl -X POST https://zerosoft.ai/api/v1/links/track/sale \
  -H "Authorization: Bearer zs_…" -H "Content-Type: application/json" \
  -d '{"customerExternalId":"user_123","amount":4900,"currency":"USD","invoiceId":"inv_1"}'
```

Três regras para não errar:

1. **O valor vai na menor unidade**: `4900` é 49,00. É um inteiro, sem casas decimais.
2. **`invoiceId` evita contar duas vezes.** A mesma fatura reenviada não soma outra venda. Use o id real da sua fatura ou pagamento.
3. **Você pode enviar `clickId` no lugar de `customerExternalId`** para uma compra direta, sem lead anterior.

## Com o Stripe, sem escrever a segunda chamada

Se você cobra pelo Stripe, a conexão do workspace conta como vendas os Checkouts pagos e as faturas pagas, e as faturas seguintes do mesmo cliente também contam, então a receita recorrente é atribuída ao link original. Para o Link saber de quem é cada pagamento, passe o click id ao criar a sessão de Checkout, ou coloque em `metadata.zs_customer_id` o mesmo id que você usou no lead. A Shopify funciona com um webhook de pagamento do pedido: cada loja cola o seu segredo de assinatura.

## O que olhar depois

Na tela do link e na análise geral aparecem a taxa de leads, o funil de cliques para leads e vendas, a receita e a lista de conversões, que você pode exportar em CSV. Uma rotina simples para um time pequeno:

- **Toda segunda**, olhe a receita da semana por link antes dos cliques.
- **Compare a taxa de lead por link.** Um link com poucos cliques e taxa alta merece mais divulgação. Um com muitos cliques e zero leads costuma ter problema de destino, não de público.
- **Combine com o A/B de destinos.** Se um link manda para duas páginas com peso 50/50, a taxa de lead por variante mostra qual converte.
- **Veja o país e o dispositivo** de cada conversão antes de mudar uma campanha inteira.

Também é emitido o evento `link.lead` para os seus webhooks, útil para um Flow avisar no canal de vendas toda vez que entra um lead de um link específico.

## O que ainda não existe

Para o post ser útil e não só comercial: o Link não tem programa de parceiros nem de afiliados com pagamentos, que é o que o Dub vende em cima das conversões. E a atribuição é de primeiro clique, sem divisão entre vários contatos. Se você precisa disso hoje, o Link ainda não atende. Aparece como pendente na tabela pública de paridade do Link.

## Resumo

- Ative **Medir leads e vendas** só nos links que você quer atribuir.
- Cole o script, guarde o click id no seu domínio e envie-o do servidor no cadastro.
- Envie as vendas com `invoiceId` e valores em centavos, ou conecte o Stripe.
- Decida com receita por link, não com cliques.

Se você precisa de um destino diferente por país ou de um A/B antes de medir, [este post explica como montar](/blog/un-link-varios-destinos-pais-dispositivo-ab). Para uma convenção de UTMs que não se desmonte, veja [UTMs sem planilha](/blog/utms-sin-planilla).
