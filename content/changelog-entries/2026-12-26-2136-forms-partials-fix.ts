import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-2136-forms-partials-fix',
  date: '2026-12-26',
  title: {
    en: 'Forms: partial responses arrive more reliably, and the Partial tab says when they are off',
    es: 'Forms: las respuestas parciales llegan mejor, y la pestaña Parciales avisa cuando están apagadas',
    pt: 'Forms: as respostas parciais chegam melhor, e a aba Parciais avisa quando estão desativadas',
  },
  items: [
    {
      product: 'forms',
      en: 'The "Save my answers as I go" checkbox now shows on every question of a one-at-a-time form, so people can opt in after they start or after resuming. Reloading the page keeps updating the same partial instead of opening a new one, two quick saves no longer create two rows, and sending the form always replaces the partial. Unticking the box deletes what was saved.',
      es: 'La casilla "Guardar mis respuestas a medida que avanzo" ahora aparece en cada pregunta de un formulario de a una, así se puede tildar después de empezar o al retomar. Recargar la página sigue actualizando la misma parcial en vez de abrir otra, dos guardados seguidos ya no crean dos filas y enviar el formulario siempre reemplaza la parcial. Destildar la casilla borra lo guardado.',
      pt: 'A caixa "Salvar minhas respostas conforme avanço" agora aparece em cada pergunta de um formulário de uma por vez, então dá para marcá-la depois de começar ou ao retomar. Recarregar a página continua atualizando a mesma parcial em vez de abrir outra, dois salvamentos seguidos não criam mais duas linhas e enviar o formulário sempre substitui a parcial. Desmarcar a caixa apaga o que foi salvo.',
    },
    {
      product: 'forms',
      en: 'When partial responses are off for a form, Responses › Partial says so and links to the setting. When they are on, it explains that people have to tick the checkbox. The limit of new partials per network is now 10 a day, so a few test runs no longer block it for a month.',
      es: 'Cuando un formulario tiene las respuestas parciales apagadas, Respuestas › Parciales lo dice y lleva al ajuste. Cuando están prendidas, explica que las personas tienen que tildar la casilla. El tope de parciales nuevas por red ahora es de 10 por día, así unas pocas pruebas ya no lo traban por un mes.',
      pt: 'Quando um formulário tem as respostas parciais desativadas, Respostas › Parciais avisa e leva à configuração. Quando estão ativadas, explica que as pessoas precisam marcar a caixa. O limite de parciais novas por rede agora é de 10 por dia, então alguns testes não o travam mais por um mês.',
    },
  ],
} satisfies ChangelogEntry;
