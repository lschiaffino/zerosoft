import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-0021-track-email-own-address',
  date: '2026-12-06',
  title: {
    en: 'Track: take requests at your own email address',
    es: 'Track: recibí pedidos en tu propia dirección de email',
    pt: 'Track: receba pedidos no seu próprio endereço de e-mail',
  },
  items: [
    {
      product: 'track',
      en: 'In team settings, Triage, each intake address can have your own address, like support@yourcompany.com, forwarded to it. The page shows how to set up forwarding in Google Workspace, Microsoft 365 or Gmail, says when the first forwarded email arrives, and shows the Gmail confirmation code instead of turning it into an issue.',
      es: 'En los ajustes del team, Triage, cada dirección de entrada puede tener tu propia dirección, como soporte@tuempresa.com, reenviada a ella. La página explica cómo configurar el reenvío en Google Workspace, Microsoft 365 o Gmail, avisa cuando llega el primer email reenviado y muestra el código de confirmación de Gmail en vez de convertirlo en un issue.',
      pt: 'Nos ajustes do team, Triagem, cada endereço de entrada pode ter o seu próprio endereço, como suporte@suaempresa.com, encaminhado para ele. A página explica como configurar o encaminhamento no Google Workspace, Microsoft 365 ou Gmail, avisa quando chega o primeiro e-mail encaminhado e mostra o código de confirmação do Gmail em vez de transformá-lo em um issue.',
    },
    {
      product: 'track',
      en: 'Replies to the sender can go out from your own address: add the DNS records the page lists (one proves the domain is yours) and check them. Until the domain is verified, replies are sent from the app’s address as before.',
      es: 'Las respuestas a quien escribió pueden salir desde tu propia dirección: cargá los registros DNS que muestra la página (uno prueba que el dominio es tuyo) y revisalos. Hasta que el dominio quede verificado, las respuestas salen desde la dirección de la app, como antes.',
      pt: 'As respostas a quem escreveu podem sair do seu próprio endereço: adicione os registros DNS que a página mostra (um prova que o domínio é seu) e verifique. Até o domínio ser verificado, as respostas saem do endereço do app, como antes.',
    },
  ],
} satisfies ChangelogEntry;
