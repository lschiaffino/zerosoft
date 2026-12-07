import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-scim-provisioning',
  date: '2026-12-07',
  title: {
    en: 'SCIM provisioning for Okta and Microsoft Entra',
    es: 'Aprovisionamiento SCIM para Okta y Microsoft Entra',
    pt: 'Provisionamento SCIM para Okta e Microsoft Entra',
  },
  items: [
    {
      product: 'platform',
      en: 'With a Zerosoft Enterprise license, owners and admins create a SCIM token in Settings › Workspace › SCIM and paste it with the base URL in Okta, Microsoft Entra or another identity provider. The provider then adds people with an email at the workspace’s domains as members, with the apps chosen in Domains, finds people already in the workspace, deactivates and reactivates them, and follows an email change. Deactivating removes access in every app and keeps their work. Each change shows in the Members change log and the Security log. The token is shown once, stored hashed, and can be revoked at any time. SAML sign-in and group push are not available yet.',
      es: 'Con una licencia Zerosoft Enterprise, el owner y los admins crean un token SCIM en Ajustes › Workspace › SCIM y lo pegan con la URL base en Okta, Microsoft Entra u otro proveedor de identidad. Desde ahí el proveedor suma como members a las personas con email en los dominios del workspace, con las apps elegidas en Dominios, encuentra a quienes ya están, las desactiva y reactiva, y sigue un cambio de email. Desactivar corta el acceso en todas las apps y conserva su trabajo. Cada cambio queda en el registro de Miembros y en el de Seguridad. El token se ve una sola vez, se guarda hasheado y se puede revocar cuando quieras. Todavía no hay login con SAML ni grupos.',
      pt: 'Com uma licença Zerosoft Enterprise, o owner e os admins criam um token SCIM em Configurações › Workspace › SCIM e colam com a URL base no Okta, no Microsoft Entra ou em outro provedor de identidade. A partir daí o provedor adiciona como members as pessoas com e-mail nos domínios do workspace, com os apps escolhidos em Domínios, encontra quem já está, desativa e reativa, e acompanha uma troca de e-mail. Desativar corta o acesso em todos os apps e mantém o trabalho. Cada mudança fica no registro de Membros e no de Segurança. O token aparece uma só vez, fica guardado com hash e pode ser revogado quando quiser. Ainda não há login com SAML nem grupos.',
    },
  ],
} satisfies ChangelogEntry;
