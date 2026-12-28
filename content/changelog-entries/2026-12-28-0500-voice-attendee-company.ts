import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0500-voice-attendee-company',
  date: '2026-12-28',
  title: {
    en: 'Voice: attendees from a subdomain show under their company',
    es: 'Voice: los asistentes con correo de un subdominio aparecen bajo su empresa',
    pt: 'Voice: participantes com e-mail de um subdomínio aparecem sob a empresa deles',
  },
  items: [
    {
      product: 'voice',
      en: 'In the attendee list of a meeting, someone with an address like name@eng.ibm.com was grouped under "Eng" instead of "Ibm" whenever the company name had three letters or fewer. Now only real country suffixes such as .co.uk or .com.ar are skipped, so short company names show as they should.',
      es: 'En la lista de asistentes de una reunión, alguien con un correo como nombre@eng.ibm.com quedaba agrupado bajo "Eng" en vez de "Ibm" cuando el nombre de la empresa tenía tres letras o menos. Ahora solo se saltean los sufijos de país de verdad, como .co.uk o .com.ar, y los nombres cortos de empresa aparecen bien.',
      pt: 'Na lista de participantes de uma reunião, alguém com um e-mail como nome@eng.ibm.com ficava agrupado sob "Eng" em vez de "Ibm" quando o nome da empresa tinha três letras ou menos. Agora só os sufixos de país de verdade, como .co.uk ou .com.ar, são ignorados, e os nomes curtos de empresa aparecem certo.',
    },
  ],
} satisfies ChangelogEntry;
