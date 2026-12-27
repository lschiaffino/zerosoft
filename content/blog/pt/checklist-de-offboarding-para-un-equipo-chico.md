---
title: "Checklist de desligamento para uma equipe pequena, com modelo"
description: "Uma checklist de desligamento com 18 tarefas, responsável e prazo, e como montá-la no People para que cortar acessos e recuperar equipamentos não dependa da memória."
date: "2026-12-26"
author: "zerosoft"
tags: ["people", "bamboohr", "guia"]
---

Quando alguém sai de uma equipe de dez pessoas, ninguém tem um processo. Alguém lembra do email, esquece a conta na ferramenta de design, e três meses depois descobre que a pessoa ainda tem acesso ao repositório. Uma checklist de desligamento resolve isso: uma lista curta, com um responsável por tarefa e uma data.

A BambooHR publica [um guia com dez dicas de offboarding](https://www.bamboohr.com/blog/exit-formalities-for-offboarding) e um modelo para baixar. É um bom ponto de partida, pensado para empresas com um departamento de RH. Aqui vai a versão para equipes em que o fundador, o gestor e quem cuida de TI são três pessoas, ou a mesma.

## O que ela precisa cobrir

Todo desligamento mexe com quatro coisas:

1. **Conhecimento.** O que a pessoa sabe e não está escrito.
2. **Acessos.** Contas, chaves e permissões.
3. **Coisas.** Notebooks, cartões, chaves.
4. **Pessoas.** A equipe, os clientes e quem está saindo.

Se uma tarefa não cai em nenhuma das quatro, provavelmente sobra.

## O modelo: 18 tarefas

Os prazos são dias em relação ao último dia de trabalho. Negativo é antes. Os responsáveis são os quatro papéis do People: a pessoa, o gestor, TI e RH.

**Antes de sair**

- Combinar a data de saída e o que se comunica e quando (RH, -14)
- Avisar a equipe direta (gestor, -10)
- Listar clientes e projetos abertos da pessoa (a pessoa, -10)
- Escolher quem herda cada um (gestor, -8)
- Escrever um documento de passagem por projeto: onde está tudo, o que está pendente, quem decide o quê (a pessoa, -7)
- Passar as reuniões recorrentes para quem as herda (gestor, -5)
- Reunião de passagem com quem herda (a pessoa, -3)
- Agendar a entrevista de desligamento (RH, -3)

**No último dia**

- Devolver notebook, celular e chaves (a pessoa, 0)
- Conferir se o equipamento devolvido funciona e apagá-lo (TI, 0)
- Remover a conta dos serviços externos: email, domínio, ferramentas pagas (TI, 0)
- Trocar as senhas compartilhadas que a pessoa conhecia (TI, 0)
- Fazer a entrevista de desligamento (RH, 0)
- Encerrar o acesso ao workspace (RH, 0)

**Depois**

- Redirecionar o email e deixar uma resposta automática por 30 dias (TI, 1)
- Avisar os clientes quem é o novo contato (gestor, 1)
- Confirmar com a contabilidade o acerto final e as férias pendentes (RH, 3)
- Aos 30 dias, conferir que não sobrou nenhuma conta no nome da pessoa (TI, 30)

São 18 no total. Uma equipe de cinco pessoas pode apagar metade. O importante é que cada tarefa que ficar tenha nome e data.

## Como montar no People

No [People](/products/people), a aba de onboarding cuida das duas checklists. Para desligamento:

1. Em **Modelos**, clique em **Novo modelo** e escolha o tipo **Offboarding**.
2. Com **Adicionar tarefa**, preencha cada uma com título, detalhe, **Quem faz** (A pessoa, Seu gestor, TI ou RH) e os **Dias a partir da data de saída**. O campo aceita de -365 a 365, e um modelo guarda até 100 tarefas.
3. Quando alguém sai, abra o perfil e use **Offboarding**. Ele pede o **Último dia**, a **Checklist de saída** que você quer iniciar e uma caixa, **Remover do workspace**.
4. Ao confirmar, os prazos são calculados a partir do último dia e cada responsável vê suas tarefas.

Algumas coisas acontecem sozinhas:

- O perfil passa ao estado "De saída". Se o último dia já passou, o perfil avisa que a data de saída passou e pede confirmação, e você encerra com **Concluir saída**. Se os planos mudarem, existe **Cancelar saída**.
- Os bloqueios que as folgas aprovadas da pessoa deixavam na agenda do Cal são cancelados a partir do último dia.
- A mudança de estado fica registrada no histórico do perfil.
- Quem tem uma tarefa aberta recebe um lembrete no app e por email no dia anterior, no dia do vencimento e no dia seguinte, às 9:00 do seu fuso horário.
- A pessoa que está saindo vê só as próprias tarefas. O que TI ou RH fazem, como remover acessos ou a entrevista, fica oculto para ela.

## Cortar acessos de verdade

A caixa **Remover do workspace** faz o mesmo que remover alguém em **Configurações › Membros**: corta as chaves de API e o acesso ao Cal, Chat, Talk, Track e Docs, e o que a pessoa tinha compartilhado. É preciso ser owner ou admin do workspace, e um admin não remove outro admin. Se não for possível, nada muda no perfil.

Dois limites. A caixa corta o acesso ao zerosoft e a mais nada: email, domínio e ferramentas de terceiros ficam nas tarefas de TI. E corta agora, não às 18h do último dia, então marque quando o expediente terminar ou deixe esse passo como tarefa do RH com prazo 0.

## A entrevista de desligamento

O People tem um formulário próprio: motivo principal (outro emprego, salário, crescimento, gestor, mudança, pessoal, demissão, desempenho ou outro), quanto nos recomendaria de 0 a 10, se pode ser recontratada, o que gostou, o que poderia melhorar e notas do RH. Só o RH vê, fica criptografada, e cada visualização é registrada na auditoria.

Para ser útil, faça as mesmas cinco perguntas sempre:

1. O que fez você começar a procurar outro emprego?
2. De qual parte do seu trabalho você mais gostava?
3. O que teria feito você ficar?
4. O que você diria a quem te substituir sobre como as coisas funcionam aqui?
5. Você trabalharia conosco de novo?

Com cinco ou seis saídas você já vê padrões. Com uma, não tire conclusões.

## Automatizar com o Flow

O desligamento dispara o evento `people.offboarded`, que você pode usar como gatilho no [Flow](/products/flow). Um flow simples pode avisar a TI num canal do [Chat](/products/chat) com o nome e a data, ou criar tarefas no [Track](/products/track). Só funciona com flows criados pelo RH. Mudanças nos campos do perfil não disparam nada.

## O que falta

O People ainda não tem um pacote de documentos de saída para assinar nem integração com folha de pagamento, então o acerto final continua sendo uma tarefa manual do RH. Também não remove acessos em serviços fora do zerosoft. O detalhe linha a linha está na tabela de paridade do [People](/products/people), e a comparação completa em [zerosoft vs BambooHR](/compare/zerosoft-vs-bamboohr).

## Custo

O People vem com o core: $0 no seu servidor, e o zerosoft Cloud não cobra por assento. A BambooHR cobra conforme o tamanho da empresa, com os valores na [página de preços](https://www.bamboohr.com/pricing). Para uma equipe pequena, o custo de uma checklist é o tempo de escrevê-la uma vez. Cole o modelo acima, apague o que não se aplica e deixe pronto antes de alguém precisar.
