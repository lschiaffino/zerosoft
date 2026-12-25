import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-2300-inbox-reply-from-alias',
  date: '2026-12-24',
  title: {
    en: 'Inbox: reply from the right address',
    es: 'Inbox: responder desde la dirección correcta',
    pt: 'Inbox: responder do endereço certo',
  },
  items: [
    {
      product: 'inbox',
      en: 'A Gmail account with send-as aliases (hello@, sales@) now shows a From menu above the reply field. It starts on the address the last email came to, and the reply goes out from the one you pick. Your own addresses never get the reply, a scheduled reply keeps its address, and the sent email shows which one it came from.',
      es: 'Una cuenta de Gmail con alias "Enviar como" (hola@, ventas@) ahora muestra un menú De sobre el campo de respuesta. Arranca en la dirección a la que llegó el último correo, y la respuesta sale desde la que elijas. Tus propias direcciones nunca reciben la respuesta, una respuesta programada conserva su dirección, y el correo enviado muestra desde cuál salió.',
      pt: 'Uma conta do Gmail com aliases "Enviar como" (ola@, vendas@) agora mostra um menu De acima do campo de resposta. Ele começa no endereço para o qual chegou o último e-mail, e a resposta sai do que você escolher. Seus próprios endereços nunca recebem a resposta, uma resposta agendada mantém o endereço, e o e-mail enviado mostra de qual saiu.',
    },
  ],
} satisfies ChangelogEntry;
