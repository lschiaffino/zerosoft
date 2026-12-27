import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-2242-crew-pr-text',
  date: '2026-12-21',
  title: {
    en: 'Crew: write the pull request from the changes',
    es: 'Crew: el pull request redactado desde los cambios',
    pt: 'Crew: o pull request escrito a partir das mudanças',
  },
  items: [
    {
      product: 'crew',
      en: 'Open pull request now shows the title and description before anything reaches GitHub, and you can edit both or open it as a draft. Write from the changes fills them with the model, which reads the diff and the requests of the task. When a follow-up adds changes to an open pull request, Push asks for the commit message the same way. Crew still adds the branch and, if the task came from an issue, the line that closes it. Nothing is saved until you confirm, and the text uses the AI tokens of your workspace.',
      es: 'Abrir pull request ahora muestra el título y la descripción antes de mandar nada a GitHub, y podés cambiar los dos o abrirlo como borrador. Redactar desde los cambios los llena con el modelo, que lee el diff y los pedidos de la tarea. Cuando un seguimiento suma cambios a un pull request abierto, Subir te pide el mensaje del commit de la misma forma. Crew sigue sumando la rama y, si la tarea salió de un issue, la línea que lo cierra. No se guarda nada hasta que confirmás, y el texto usa los tokens de IA de tu workspace.',
      pt: 'Abrir pull request agora mostra o título e a descrição antes de mandar qualquer coisa ao GitHub, e você pode mudar os dois ou abrir como rascunho. Escrever a partir das mudanças preenche os campos com o modelo, que lê o diff e os pedidos da tarefa. Quando um acompanhamento adiciona mudanças a um pull request aberto, Enviar pede a mensagem do commit do mesmo jeito. O Crew continua adicionando a branch e, se a tarefa veio de uma issue, a linha que a fecha. Nada é salvo até você confirmar, e o texto usa os tokens de IA do seu workspace.',
    },
  ],
} satisfies ChangelogEntry;
