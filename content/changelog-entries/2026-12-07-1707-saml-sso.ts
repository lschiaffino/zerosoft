import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-saml-sso',
  date: '2026-12-07',
  title: {
    en: 'SAML single sign-on for Okta and Microsoft Entra',
    es: 'Inicio de sesión único SAML para Okta y Microsoft Entra',
    pt: 'Login único SAML para Okta e Microsoft Entra',
  },
  items: [
    {
      product: 'platform',
      en: 'With a zerosoft Enterprise license, owners and admins connect Okta, Microsoft Entra or another SAML 2.0 identity provider in Settings › Workspace › SAML single sign-on: copy the ACS URL and entity ID or download the metadata, prove each domain with a DNS TXT record, and load the provider’s metadata by URL or XML. People who type an email at those domains on the sign-in page go to the identity provider, and someone new joins as a member with the apps chosen in Domains, never as an admin. You can also require SSO for people at those domains: they can’t sign in with Google or a code, and the owner keeps the usual sign-in as emergency access. Every SSO sign-in, block and settings change shows in the Members change log and the Security log. Not yet tried against a live Okta or Entra tenant.',
      es: 'Con una licencia zerosoft Enterprise, el owner y los admins conectan Okta, Microsoft Entra u otro proveedor de identidad SAML 2.0 en Ajustes › Workspace › Inicio de sesión único SAML: copian la URL de ACS y el entity ID o bajan la metadata, prueban cada dominio con un registro TXT en el DNS y cargan la metadata del proveedor por URL o XML. Quien pone un email de esos dominios en la pantalla de entrar va al proveedor de identidad, y alguien nuevo se suma como member con las apps elegidas en Dominios, nunca como admin. También se puede exigir SSO a las personas de esos dominios: no pueden entrar con Google ni con un código, y el owner conserva el login de siempre como acceso de emergencia. Cada entrada por SSO, cada bloqueo y cada cambio de configuración quedan en el registro de Miembros y en el de Seguridad. Todavía no se probó contra un tenant real de Okta o Entra.',
      pt: 'Com uma licença zerosoft Enterprise, o owner e os admins conectam o Okta, o Microsoft Entra ou outro provedor de identidade SAML 2.0 em Configurações › Workspace › Login único SAML: copiam a URL de ACS e o entity ID ou baixam a metadata, comprovam cada domínio com um registro TXT no DNS e carregam a metadata do provedor por URL ou XML. Quem digita um e-mail desses domínios na tela de entrar vai para o provedor de identidade, e alguém novo entra como member com os apps escolhidos em Domínios, nunca como admin. Também dá para exigir SSO das pessoas desses domínios: elas não conseguem entrar com o Google nem com um código, e o owner mantém o login de sempre como acesso de emergência. Cada entrada por SSO, cada bloqueio e cada mudança de configuração ficam no registro de Membros e no de Segurança. Ainda não foi testado em um tenant real de Okta ou Entra.',
    },
  ],
} satisfies ChangelogEntry;
