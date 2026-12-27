import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-2000-lines-auto-attended',
  date: '2026-12-14',
  title: {
    en: 'Lines: a chat is marked as handled on its own when your team replies',
    es: 'Lines: un chat queda atendido solo cuando responde tu equipo',
    pt: 'Lines: uma conversa fica atendida sozinha quando sua equipe responde',
  },
  items: [
    {
      product: 'groups',
      en: 'The "Waiting for a reply" notice above a chat now goes away by itself, without "Mark as handled", when the team replies: from Lines, from the phone of any connected line, or from a teammate\'s number in a group (Settings › Internal contacts). It also goes away in a chat you have open, without reloading, and the list and counters agree with it. A reply that WhatsApp delivers late still counts, and adding a teammate\'s number clears the groups where they had already replied. A customer who writes after your reply starts the wait again.',
      es: 'El aviso de "Esperando respuesta" arriba de un chat ahora se va solo, sin "Marcar como atendido", cuando responde el equipo: desde Lines, desde el teléfono de cualquier línea conectada o desde el número de alguien del equipo en un grupo (Ajustes › Contactos internos). También se va en un chat que tenés abierto, sin recargar, y la lista y los contadores dicen lo mismo. Una respuesta que WhatsApp entrega tarde igual cuenta, y sumar el número de alguien del equipo deja atendidos los grupos donde ya había respondido. Un cliente que escribe después de tu respuesta vuelve a hacer esperar al chat.',
      pt: 'O aviso de "Aguardando resposta" acima de uma conversa agora some sozinho, sem "Marcar como atendida", quando a equipe responde: pelo Lines, pelo telefone de qualquer linha conectada ou pelo número de alguém da equipe em um grupo (Configurações › Contatos internos). Também some em uma conversa que você está vendo, sem recarregar, e a lista e os contadores mostram o mesmo. Uma resposta que o WhatsApp entrega atrasada também conta, e adicionar o número de alguém da equipe deixa atendidos os grupos onde já tinha respondido. Um cliente que escreve depois da sua resposta faz a conversa esperar de novo.',
    },
  ],
} satisfies ChangelogEntry;
