import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0330-chat-canned-spacing',
  date: '2026-12-27',
  title: {
    en: 'Chat: saved replies keep their indentation and spacing',
    es: 'Chat: las respuestas guardadas conservan sangrías y espacios',
    pt: 'Chat: as respostas salvas mantêm recuos e espaços',
  },
  items: [
    {
      product: 'chat',
      en: 'Inserting a saved reply flattened indented steps and code and removed the space before ":)" or "?", even when no variable was empty. Now only the space left by an empty variable, like {{first_name}}, is tidied up, and the rest arrives as you wrote it.',
      es: 'Al insertar una respuesta guardada se aplanaban los pasos sangrados y el código, y se borraba el espacio antes de ":)" o "?", aunque no quedara ninguna variable vacía. Ahora solo se acomoda el espacio que deja una variable vacía, como {{first_name}}, y el resto llega tal como lo escribiste.',
      pt: 'Ao inserir uma resposta salva, os passos com recuo e o código ficavam achatados e o espaço antes de ":)" ou "?" sumia, mesmo sem nenhuma variável vazia. Agora só o espaço deixado por uma variável vazia, como {{first_name}}, é ajustado, e o resto chega como você escreveu.',
    },
  ],
} satisfies ChangelogEntry;
