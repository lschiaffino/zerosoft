import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0055-snippet-fields',
  date: '2026-12-16',
  title: {
    en: 'Inbox and Lines: fields to fill in snippets and quick replies',
    es: 'Inbox y Lines: campos para completar en snippets y respuestas rápidas',
    pt: 'Inbox e Lines: campos para preencher em snippets e respostas rápidas',
  },
  items: [
    {
      product: 'inbox',
      en: 'A snippet can have fields to fill in, like in Superhuman: write any word in braces, like {day} or {price}, and when you insert the snippet the first one is selected so you type over it, and Tab goes to the next one (Shift+Tab to the previous). {name}, {first_name} and now {last_name} are still replaced with the chat name. It works with ; and with / in WhatsApp chats and email threads.',
      es: 'Un snippet puede tener campos para completar, como en Superhuman: escribí cualquier palabra entre llaves, como {día} o {precio}, y al insertar el snippet el primero queda marcado para escribir encima, y Tab pasa al siguiente (Shift+Tab, al anterior). {nombre}, {primer_nombre} y ahora {apellido} se siguen reemplazando por el nombre del chat. Funciona con ; y con / en chats de WhatsApp y en hilos de correo.',
      pt: 'Um snippet pode ter campos para preencher, como no Superhuman: escreva qualquer palavra entre chaves, como {dia} ou {preço}, e ao inserir o snippet o primeiro fica selecionado para você digitar por cima, e Tab passa para o próximo (Shift+Tab, para o anterior). {nome}, {primeiro_nome} e agora {sobrenome} continuam sendo trocados pelo nome da conversa. Funciona com ; e com / nas conversas do WhatsApp e nos e-mails.',
    },
    {
      product: 'groups',
      en: 'Quick replies get the same fields: a word in braces in a quick reply is selected when you insert it with /, and Tab moves to the next one.',
      es: 'Las respuestas rápidas tienen los mismos campos: una palabra entre llaves en una respuesta rápida queda marcada al insertarla con /, y Tab pasa a la siguiente.',
      pt: 'As respostas rápidas ganham os mesmos campos: uma palavra entre chaves numa resposta rápida fica selecionada ao inseri-la com /, e Tab passa para a próxima.',
    },
  ],
} satisfies ChangelogEntry;
