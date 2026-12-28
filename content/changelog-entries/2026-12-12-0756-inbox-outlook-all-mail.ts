import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-0756-inbox-outlook-all-mail',
  date: '2026-12-12',
  title: {
    en: 'Inbox brings all your Outlook mail, as it does with Gmail',
    es: 'Inbox trae todo tu correo de Outlook, como con Gmail',
    pt: 'O Inbox traz todo o seu e-mail do Outlook, como no Gmail',
  },
  items: [
    {
      product: 'inbox',
      en: 'When you connect Outlook or Microsoft 365, Inbox shows your recent inbox right away and then brings the rest of your mail in the background, newest first, as it does with Gmail. Deleted items, junk and drafts stay out, and what is not in your Outlook inbox lands in Archived. The progress shows above the list and in Settings › Import old conversations, where you can pause it or start it again for an account you connected before. Running it again never duplicates anything.',
      es: 'Al conectar Outlook o Microsoft 365, Inbox muestra enseguida tu bandeja reciente y después trae el resto de tu correo en segundo plano, del más nuevo al más viejo, como con Gmail. Elementos eliminados, Correo no deseado y Borradores quedan afuera, y lo que no está en la bandeja de Outlook queda en Archivados. El avance se ve arriba de la lista y en Ajustes › Importar conversaciones viejas, donde se puede pausar o empezar de nuevo para una cuenta que conectaste antes. Volver a correrla nunca duplica nada.',
      pt: 'Ao conectar o Outlook ou o Microsoft 365, o Inbox mostra na hora sua caixa de entrada recente e depois traz o resto do seu e-mail em segundo plano, do mais novo ao mais antigo, como no Gmail. Itens excluídos, Lixo eletrônico e Rascunhos ficam de fora, e o que não está na caixa de entrada do Outlook fica em Arquivados. O progresso aparece acima da lista e em Configurações › Importar conversas antigas, onde dá para pausar ou começar de novo para uma conta que você conectou antes. Rodar de novo nunca duplica nada.',
    },
    {
      product: 'inbox',
      en: 'The Gmail and Outlook rows on the Inbox comparison page now say that received emails show with their own formatting.',
      es: 'Las filas de Gmail y Outlook en la comparación de Inbox ahora dicen que los correos recibidos se ven con su formato.',
      pt: 'As linhas do Gmail e do Outlook na comparação do Inbox agora dizem que os e-mails recebidos aparecem com a formatação deles.',
    },
  ],
} satisfies ChangelogEntry;
