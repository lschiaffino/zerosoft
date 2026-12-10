import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-crm-conditional-properties',
  date: '2026-12-10',
  title: {
    en: 'CRM: conditional property logic',
    es: 'CRM: lógica condicional de propiedades',
    pt: 'CRM: lógica condicional de propriedades',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM settings › Data has a new Conditional property logic section, like the one in HubSpot. For contacts, companies and deals, an admin picks a dropdown, multiple checkboxes or yes/no custom property and the values that show another custom property: for example, Seats only when Plan is Pro or Enterprise. If the dependent property has options, the rule can also limit which ones it offers. The record page, the preview and the create forms follow the rules as soon as the controlling value changes. Hiding a property keeps its saved value, a hidden required property is not asked for when creating a record, and people only get the rules for properties they can see.',
      es: 'Ajustes del CRM › Datos tiene una sección nueva, Lógica condicional de propiedades, como la de HubSpot. En contactos, empresas y deals, un admin elige una propiedad personalizada desplegable, de casillas múltiples o de sí/no y los valores que muestran otra propiedad personalizada: por ejemplo, Puestos solo cuando Plan es Pro o Enterprise. Si la dependiente tiene opciones, la regla también puede limitar cuáles ofrece. La ficha, la vista previa y los formularios de alta siguen las reglas apenas cambia el valor que controla. Ocultar una propiedad conserva su valor guardado, una obligatoria oculta no se pide al crear un registro, y cada persona recibe solo las reglas de propiedades que puede ver.',
      pt: 'Configurações do CRM › Dados tem uma seção nova, Lógica condicional de propriedades, como a do HubSpot. Em contatos, empresas e negócios, um admin escolhe uma propriedade personalizada de lista suspensa, caixas múltiplas ou sim/não e os valores que mostram outra propriedade personalizada: por exemplo, Assentos só quando Plano é Pro ou Enterprise. Se a dependente tem opções, a regra também pode limitar quais ela oferece. A página do registro, a pré-visualização e os formulários de criação seguem as regras assim que o valor que controla muda. Ocultar uma propriedade mantém o valor salvo, uma obrigatória oculta não é pedida ao criar um registro, e cada pessoa recebe só as regras das propriedades que pode ver.',
    },
  ],
} satisfies ChangelogEntry;
