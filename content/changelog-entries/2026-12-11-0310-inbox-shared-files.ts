import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-0310-inbox-shared-files',
  date: '2026-12-11',
  title: {
    en: 'Shared threads show their photos, files and formatted email',
    es: 'Los hilos compartidos muestran sus fotos, archivos y el correo con formato',
    pt: 'As conversas compartilhadas mostram fotos, arquivos e o e-mail com formatação',
  },
  items: [
    {
      product: 'inbox',
      en: 'When a teammate shares an email thread or a WhatsApp chat with you, Shared with me now shows what the owner sees: photos, videos, voice notes you can play, documents with the PDF preview, the email with its formatting and its own images, and attachments to download. Very large email attachments show their name and size; ask the owner for them.',
      es: 'Cuando alguien del equipo te comparte un hilo de correo o un chat de WhatsApp, Compartidos conmigo ahora muestra lo mismo que ve quien lo compartió: fotos, videos, notas de voz para escuchar, documentos con la vista previa del PDF, el correo con su formato y sus imágenes, y los adjuntos para bajar. Los adjuntos de correo muy grandes muestran su nombre y tamaño; pedíselos a quien lo compartió.',
      pt: 'Quando alguém da equipe compartilha com você um e-mail ou uma conversa do WhatsApp, Compartilhados comigo agora mostra o mesmo que a pessoa vê: fotos, vídeos, notas de voz para ouvir, documentos com a prévia do PDF, o e-mail com sua formatação e suas imagens, e os anexos para baixar. Anexos de e-mail muito grandes mostram nome e tamanho; peça a quem compartilhou.',
    },
    {
      product: 'inbox',
      en: 'Access to the files is checked on every request: when the owner stops sharing, or either of you leaves the workspace, the files stop opening too.',
      es: 'El acceso a los archivos se revisa en cada pedido: cuando quien lo compartió deja de compartirlo, o alguna de las dos personas sale del workspace, los archivos también dejan de abrirse.',
      pt: 'O acesso aos arquivos é verificado a cada pedido: quando a pessoa para de compartilhar, ou uma das duas sai do workspace, os arquivos também deixam de abrir.',
    },
  ],
} satisfies ChangelogEntry;
