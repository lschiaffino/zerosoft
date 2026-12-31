---
title: "zerosoft CRM vs. HubSpot: o que cada um faz hoje"
description: "HubSpot vs. zerosoft CRM, revisado em dezembro de 2026: onde o HubSpot ganha, o que o zerosoft faz hoje (assinatura, pagamento, chamadas, IA) e quem deve escolher qual."
date: "2026-10-05"
updated: "2026-12-29"
author: "zerosoft"
tags: ["crm", "hubspot", "comparativo"]
---

O HubSpot é uma plataforma de marketing, vendas, atendimento e conteúdo com um CRM no meio, construída ao longo de quase duas décadas por uma empresa grande. O zerosoft CRM é um CRM de vendas: contatos, empresas, negócios, leads e tickets, com email, chamadas, cotações e relatórios em volta. Este post diz onde o HubSpot ganha, o que o zerosoft CRM faz hoje e quem deveria escolher qual.

A primeira versão é de outubro. Revisamos em 29 de dezembro de 2026 contra o código e a [tabela de paridade do CRM](/products/crm), porque várias coisas que dizíamos faltar já existem: assinatura e pagamento em cotações, chamadas pelo navegador, resumos e assistente com IA, auditoria, permissões por campo e sync com o HubSpot.

## A versão curta

- **Fique no HubSpot** se o seu marketing passa pelo CRM (campanhas em massa, landing pages, nutrição por comportamento no site), se você depende do marketplace de integrações, se o time vende pelo app do celular ou se usa objetos personalizados com pipelines e workflows.
- **Olhe o zerosoft CRM** se o que você usa é pipeline, fichas, email e chamadas de vendas, cotações e relatórios, se está pagando por assentos que não usa, e se prefere ser dono do banco de dados, da API e do código.

## Onde o HubSpot ainda está à frente

**Marketing.** Campanhas de email em massa, landing pages, fluxos de nutrição e segmentação por comportamento no site. O zerosoft CRM não tem módulo de marketing: tem formulários de captura, lead scoring e sequências de vendas um a um.

**Integrações.** O HubSpot tem um marketplace enorme de apps de terceiros. Nós temos Slack, Zoom, Stripe, Zapier e Make integrados, API REST, webhooks e o Flow, que conecta com o resto da suíte e com qualquer API por HTTP. Não há diretório de apps de terceiros.

**Apps móveis.** O HubSpot tem apps nativos na App Store e no Google Play. O zerosoft CRM se instala como app web (PWA) no iOS e no Android, as telas já abertas funcionam offline e as listas e o quadro viram cartões no celular, mas não há app nas lojas.

**Email.** O HubSpot conecta Gmail e Outlook há anos. Conectar o Gmail ao zerosoft exige que o Google verifique o app para as permissões de leitura e envio; até lá só usuários de teste conseguem. A conexão com Outlook e Microsoft 365 é nova e ainda não a testamos com contas reais.

**Objetos personalizados e automação.** No zerosoft dá para criar até 20 objetos personalizados, com página, tabela, associações, importação e API, mas ainda sem pipelines, listas, workflows nem relatórios sobre eles. Os workflows são montados numa lista de passos, sem tela visual.

**Reuniões gravadas.** Chamadas e reuniões da timeline têm resumo com IA e próximos passos, mas o nosso bot que entra para gravar só funciona no Google Meet; Zoom e Teams ainda não.

**Maturidade.** Anos de uso por milhares de empresas, uma rede de parceiros e documentação de compliance. Recursos não substituem isso.

## O que o zerosoft CRM faz hoje

**Registros e associações.** Contatos, empresas, negócios, leads e tickets, cada um com timeline e tarefas. Um contato pode estar em várias empresas, com rótulos (decisor, cobrança, champion) e uma principal. Hierarquia de empresas, detecção e mesclagem de duplicados, lixeira, campos personalizados, tags e histórico de cada propriedade.

**Pipelines.** Vários pipelines com etapas e probabilidades próprias, campos obrigatórios por etapa, regras para não pular etapas, tabela e quadro kanban, ganho ou perdido com motivo e aviso de negócios parados. Mais em [como manter o pipeline em dia](/blog/higiene-del-pipeline).

**Email e chamadas.** Envio pelo seu Gmail na timeline, sincronização da caixa com as conversas no contato certo, modelos e snippets com variáveis, rastreamento de aberturas e cliques, e sequências que param sozinhas quando o contato responde, agenda ou cancela a inscrição. Chamadas pelo navegador com a Twilio (a conta e os minutos são seus), com gravação opcional com aviso, transcrição e resumo na timeline.

**Produtos e cotações.** Catálogo com SKU, impostos e recorrência; itens de linha em cada negócio; várias moedas. As cotações têm página pública onde o cliente assina (nome e assinatura desenhada, com certificado de auditoria para baixar) e paga pelo Stripe Checkout; com o pagamento, a cotação fica paga e o negócio ganho.

**Captura e qualificação.** Formulários em etapas, com campos condicionais, UTMs, CAPTCHA e responsável pela resposta ou round-robin. Até 10 lead scores com regras de propriedades, atividade e email.

**IA.** Com a IA ativada: rascunho de emails, resumo de contatos, empresas e negócios, um assistente que busca e propõe mudanças que só se aplicam quando você confirma, e agentes que completam dados de empresas e contatos ou escrevem o primeiro email de prospecção. Cada mudança e cada email passa pela sua revisão.

**Times e permissões.** Times aninhados, permissões de ver, editar e excluir por objeto (tudo, os próprios ou os do time), propriedades personalizadas somente leitura ou ocultas por time, metas e um registro de auditoria de exportações, importações, exclusões e mudanças de configuração. SSO por SAML e SCIM estão na edição Enterprise (a pasta `/ee`, com licença separada da AGPL).

**Workflows e relatórios.** Workflows para contatos, empresas, negócios e tickets com 22 gatilhos, ramos e esperas. Relatórios de funil, previsão, origem, responsável e atividade, relatórios entre objetos e dashboards com widgets. Veja [cinco receitas](/blog/workflows-crm-tareas-de-seguimiento) e [a revisão semanal](/blog/revision-semanal-del-crm).

**Importar, exportar e API.** Migração direta do HubSpot pela API (registros, atividades, associações, propriedades e listas), importação CSV com presets para o HubSpot e outros CRMs, e exportação para Excel, CSV ou JSON. API REST em `/api/v1/crm/*` com chaves com escopos, documentada em [/docs](/docs).

**O resto da suíte.** Cada agendamento do Cal cria o contato e registra a reunião, e as conversas de WhatsApp do Inbox e do Lines criam contatos e aparecem na ficha.

## Preços

O HubSpot tem um CRM gratuito e hubs pagos por plano e por assento, com alguns produtos cobrando também por contatos de marketing. Os detalhes mudam com frequência; confira a página de preços deles. Se você está entre HubSpot e Zoho, comparamos [planos, limites e exportação dos dois](/blog/zoho-crm-vs-hubspot).

Hospedar o zerosoft CRM custa $0, com todos os recursos do núcleo, sob AGPLv3. No zerosoft Cloud há um plano grátis e depois você paga pelo uso (emails, armazenamento). Não cobramos por assento nem por contato.

## Quem deveria ficar no HubSpot

- Times em que **marketing e vendas compartilham o CRM** e vivem de campanhas e landing pages.
- Empresas cujo stack depende do **marketplace de integrações**.
- Vendedores que trabalham pelo **app nativo do celular**.
- Times que **dependem do Outlook** e não querem ser os primeiros a testar uma conexão nova.
- Quem modela o negócio com **objetos personalizados com pipelines, workflows e relatórios**.

## Quem ganha com o zerosoft CRM

- Times pequenos que usam o HubSpot como **base de contatos, pipeline, email e cotações** e pagam por muito mais.
- Founders e agências que querem **sequências, cotações com assinatura e pagamento, e relatórios** sem call de vendas.
- **Desenvolvedores** que querem API documentada, exportação completa e self-hosting em SQLite ou Turso.
- Times que se importam com **onde ficam os dados dos clientes**. Mais sobre isso em [seus contatos são seus](/blog/tus-contactos-son-tuyos-no-de-hubspot).
- Quem já usa **Cal, Link, Inbox ou Lines** do zerosoft.

## Teste com os seus próprios dados

Há dois caminhos. O rápido: conecte sua conta do HubSpot nas Configurações do CRM, veja a prévia e traga contatos, empresas, negócios e atividades; importar de novo atualiza em vez de duplicar. Se quiser usar os dois por um tempo, o sync nos dois sentidos mantém o zerosoft em dia com o HubSpot a cada minuto, e a escrita no HubSpot é um interruptor separado, desligado por padrão. O manual: exporte um CSV e siga [o guia de migração por CSV](/blog/migrar-contactos-de-hubspot-por-csv).

Depois monte um pipeline e faça a próxima revisão semanal a partir dele. Uma tarde basta para saber se serve.
