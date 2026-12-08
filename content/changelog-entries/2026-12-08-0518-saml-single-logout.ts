import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-saml-single-logout',
  date: '2026-12-08',
  title: {
    en: 'SAML single logout',
    es: 'Single logout con SAML',
    pt: 'Single logout com SAML',
  },
  items: [
    {
      product: 'platform',
      en: 'With SAML single sign-on, signing out of zerosoft now also signs you out of Okta, Microsoft Entra or your other identity provider, and when the identity provider ends a session it closes that person’s SSO sessions in the workspace. Settings › Workspace › SAML single sign-on shows the single logout URL to give your provider, a signing certificate to download (zerosoft signs its logout messages with it), and an optional field for the provider’s single logout URL, which also comes from its metadata. Logout requests from the provider must be signed with its certificate and are accepted only once. Not yet tried against a live Okta or Entra tenant.',
      es: 'Con el inicio de sesión único SAML, cerrar sesión en zerosoft ahora también cierra la sesión en Okta, Microsoft Entra u otro proveedor de identidad, y cuando el proveedor termina una sesión se cierran las sesiones SSO de esa persona en el workspace. Ajustes › Workspace › Inicio de sesión único SAML muestra la URL de single logout para darle al proveedor, un certificado de firma para bajar (zerosoft firma con él sus mensajes de cierre de sesión) y un campo opcional para la URL de single logout del proveedor, que también sale de su metadata. Los pedidos de cierre del proveedor tienen que venir firmados con su certificado y se aceptan una sola vez. Todavía no se probó contra un tenant real de Okta o Entra.',
      pt: 'Com o login único SAML, sair do zerosoft agora também encerra a sessão no Okta, no Microsoft Entra ou em outro provedor de identidade, e quando o provedor encerra uma sessão as sessões SSO dessa pessoa no workspace são fechadas. Configurações › Workspace › Login único SAML mostra a URL de single logout para passar ao provedor, um certificado de assinatura para baixar (o zerosoft assina com ele as mensagens de saída) e um campo opcional para a URL de single logout do provedor, que também vem da metadata dele. Os pedidos de saída do provedor precisam vir assinados com o certificado dele e são aceitos uma só vez. Ainda não foi testado em um tenant real de Okta ou Entra.',
    },
  ],
} satisfies ChangelogEntry;
