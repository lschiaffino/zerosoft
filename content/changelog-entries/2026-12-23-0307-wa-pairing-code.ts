import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-0307-wa-pairing-code',
  date: '2026-12-23',
  title: {
    en: 'Lines and Inbox: link WhatsApp with a code instead of the QR',
    es: 'Lines e Inbox: vincular WhatsApp con un código en vez del QR',
    pt: 'Lines e Inbox: conectar o WhatsApp com um código em vez do QR',
  },
  items: [
    {
      product: 'groups',
      en: 'Next to the QR, Link with phone number instead asks for the number of that phone and shows an 8 character code. On the phone, in WhatsApp, Linked devices, Link a device, Link with phone number instead, type the code and the line links. Useful when the person who has the phone is not in front of the screen.',
      es: 'Junto al QR, Vincular con el número de teléfono pide el número de ese teléfono y muestra un código de 8 caracteres. En el teléfono, en WhatsApp, Dispositivos vinculados, Vincular un dispositivo, Vincular con el número de teléfono, se escribe el código y la línea queda vinculada. Sirve cuando quien tiene el teléfono no está frente a la pantalla.',
      pt: 'Junto ao QR, Conectar com número de telefone pede o número desse celular e mostra um código de 8 caracteres. No celular, no WhatsApp, Dispositivos conectados, Conectar dispositivo, Conectar com número de telefone, digita-se o código e a linha fica conectada. Serve quando quem tem o celular não está diante da tela.',
    },
    {
      product: 'inbox',
      en: 'The same when you link your WhatsApp in Inbox, from settings or from the empty inbox.',
      es: 'Lo mismo al vincular tu WhatsApp en Inbox, desde los ajustes o desde la bandeja vacía.',
      pt: 'O mesmo ao conectar o seu WhatsApp no Inbox, pelas configurações ou pela caixa vazia.',
    },
  ],
} satisfies ChangelogEntry;
