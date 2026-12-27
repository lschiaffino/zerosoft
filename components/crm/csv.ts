/**
 * Import CSV — parser y auto-mapeo (módulo puro, sin React, testeable con tsx).
 * Lo usa ImportPanel; no importar desde server code.
 */

export type ImportEntity = 'contacts' | 'companies' | 'deals' | 'tickets' | 'activities';

export const IMPORT_FIELDS: Record<ImportEntity, string[]> = {
  contacts: [
    'recordId',
    'fullName',
    'firstName',
    'lastName',
    'email',
    'phone',
    'jobTitle',
    'website',
    'city',
    'country',
    'mobilePhone',
    'streetAddress',
    'state',
    'postalCode',
    'timeZone',
    'linkedinUrl',
    'lifecycleStage',
    'leadStatus',
    'source',
    'ownerEmail',
    'companyName',
    'companyDomain',
  ],
  companies: [
    'recordId',
    'name',
    'domain',
    'industry',
    'employees',
    'phone',
    'website',
    'city',
    'country',
    'companyType',
    'annualRevenue',
    'streetAddress',
    'state',
    'postalCode',
    'timeZone',
    'lifecycleStage',
    'ownerEmail',
    'parentCompanyName',
    'parentCompanyDomain',
  ],
  deals: [
    'recordId',
    'name',
    'pipeline',
    'stage',
    'amount',
    'currency',
    'closeDate',
    'ownerEmail',
    'priority',
    'source',
    'description',
    'dealType',
    'nextStep',
    'wonReason',
    'companyName',
    'companyDomain',
    'contactEmail',
  ],
  // Tickets: nombre, descripción, pipeline y etapa (por nombre), prioridad, fuente, owner, y el
  // contacto (por email) y la empresa a los que se asocia (lib/crm-import.ts importTickets).
  tickets: [
    'recordId',
    'name',
    'description',
    'pipeline',
    'stage',
    'priority',
    'source',
    'ownerEmail',
    'contactEmail',
    'companyName',
    'companyDomain',
  ],
  // Actividades: tipo, asunto, cuerpo, fecha y lo propio de cada tipo, y los registros a los que se asocian
  // (que ya tienen que existir: lib/crm-import-activities.ts).
  activities: [
    'recordId',
    'activityType',
    'subject',
    'body',
    'activityDate',
    'taskStatus',
    'direction',
    'outcome',
    'duration',
    'ownerEmail',
    'contactRecordId',
    'contactEmail',
    'companyRecordId',
    'companyName',
    'companyDomain',
    'dealRecordId',
    'dealName',
  ],
};

/** Prefijo de los campos custom en el mapeo: `custom.<name>`. */
export const CUSTOM_PREFIX = 'custom.';

/** Normaliza un header: lower, sin nada que no sea [a-z0-9]. */
export function normHeader(h: string): string {
  return h.toLowerCase().trim().replace(/[^a-z0-9]/g, '');
}

/** Propiedades de fábrica de contacto nuevas (C8): una propia con el mismo nombre gana el auto-mapeo. */
const NEW_BUILTINS = new Set(['mobilePhone', 'streetAddress', 'state', 'postalCode', 'timeZone', 'linkedinUrl', 'annualRevenue', 'companyType']);

/** Aliases normalizados (lower, sin nada que no sea [a-z0-9]) → campo destino. */
const ALIASES: Record<string, string> = {
  firstname: 'firstName',
  first: 'firstName',
  nombre: 'firstName',
  givenname: 'firstName',
  lastname: 'lastName',
  last: 'lastName',
  apellido: 'lastName',
  surname: 'lastName',
  email: 'email',
  mail: 'email',
  correo: 'email',
  emailaddress: 'email',
  phone: 'phone',
  telefono: 'phone',
  tel: 'phone',
  // Celular: su propia propiedad (antes iba al teléfono).
  mobile: 'mobilePhone',
  mobilephone: 'mobilePhone',
  mobilephonenumber: 'mobilePhone',
  cell: 'mobilePhone',
  cellphone: 'mobilePhone',
  celular: 'mobilePhone',
  movil: 'mobilePhone',
  address: 'streetAddress',
  streetaddress: 'streetAddress',
  street: 'streetAddress',
  direccion: 'streetAddress',
  endereco: 'streetAddress',
  state: 'state',
  region: 'state',
  stateregion: 'state',
  province: 'state',
  provincia: 'state',
  zip: 'postalCode',
  zipcode: 'postalCode',
  postalcode: 'postalCode',
  postcode: 'postalCode',
  codigopostal: 'postalCode',
  cep: 'postalCode',
  timezone: 'timeZone',
  zonahoraria: 'timeZone',
  fusohorario: 'timeZone',
  linkedin: 'linkedinUrl',
  linkedinurl: 'linkedinUrl',
  linkedinprofile: 'linkedinUrl',
  jobtitle: 'jobTitle',
  title: 'jobTitle',
  cargo: 'jobTitle',
  position: 'jobTitle',
  role: 'jobTitle',
  website: 'website',
  web: 'website',
  site: 'website',
  sitio: 'website',
  url: 'website',
  city: 'city',
  ciudad: 'city',
  country: 'country',
  pais: 'country',
  lifecyclestage: 'lifecycleStage',
  lifecycle: 'lifecycleStage',
  leadstatus: 'leadStatus',
  status: 'leadStatus',
  source: 'source',
  origen: 'source',
  name: 'name',
  company: 'name',
  companyname: 'name',
  empresa: 'name',
  domain: 'domain',
  dominio: 'domain',
  industry: 'industry',
  industria: 'industry',
  sector: 'industry',
  employees: 'employees',
  empleados: 'employees',
  size: 'employees',
  headcount: 'employees',
};

/**
 * Parser CSV RFC 4180 minimal: comillas dobles (escape ""), comas,
 * saltos \n / \r\n y campos multilínea entre comillas.
 * Devuelve filas sin contenido filtradas.
 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let i = 0;
  const pushField = () => {
    row.push(field);
    field = '';
  };
  const pushRow = () => {
    pushField();
    rows.push(row);
    row = [];
  };
  while (i < text.length) {
    const c = text[i];
    if (inQuotes) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
        i++;
        continue;
      }
      field += c;
      i++;
      continue;
    }
    if (c === '"') {
      inQuotes = true;
      i++;
      continue;
    }
    if (c === ',') {
      pushField();
      i++;
      continue;
    }
    if (c === '\n') {
      pushRow();
      i++;
      continue;
    }
    if (c === '\r') {
      i++;
      continue;
    }
    field += c;
    i++;
  }
  pushRow();
  // Descarta filas sin ningún contenido (p.ej. la última línea vacía).
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

/** Aliases que dependen de la entidad (un "name" de deal es el nombre del deal, etc.). */
const ENTITY_ALIASES: Record<ImportEntity, Record<string, string>> = {
  contacts: {
    name: 'fullName',
    fullname: 'fullName',
    contactname: 'fullName',
    company: 'companyName',
    companyname: 'companyName',
    empresa: 'companyName',
    companydomain: 'companyDomain',
    domain: 'companyDomain',
    owner: 'ownerEmail',
    owneremail: 'ownerEmail',
  },
  companies: {
    owner: 'ownerEmail',
    owneremail: 'ownerEmail',
    parentcompany: 'parentCompanyName',
    parent: 'parentCompanyName',
    parentdomain: 'parentCompanyDomain',
    annualrevenue: 'annualRevenue',
    revenue: 'annualRevenue',
    facturacion: 'annualRevenue',
    facturacionanual: 'annualRevenue',
    ingresosanuales: 'annualRevenue',
    receita: 'annualRevenue',
    receitaanual: 'annualRevenue',
    type: 'companyType',
    companytype: 'companyType',
    tipo: 'companyType',
    tipodeempresa: 'companyType',
  },
  deals: {
    name: 'name',
    dealname: 'name',
    deal: 'name',
    title: 'name',
    pipeline: 'pipeline',
    stage: 'stage',
    dealstage: 'stage',
    etapa: 'stage',
    amount: 'amount',
    value: 'amount',
    monto: 'amount',
    valor: 'amount',
    currency: 'currency',
    moneda: 'currency',
    closedate: 'closeDate',
    expectedclosedate: 'closeDate',
    owner: 'ownerEmail',
    owneremail: 'ownerEmail',
    priority: 'priority',
    prioridad: 'priority',
    source: 'source',
    description: 'description',
    descripcion: 'description',
    dealtype: 'dealType',
    tipodedeal: 'dealType',
    nextstep: 'nextStep',
    proximopaso: 'nextStep',
    wonreason: 'wonReason',
    closedwonreason: 'wonReason',
    motivodeganado: 'wonReason',
    company: 'companyName',
    companyname: 'companyName',
    empresa: 'companyName',
    companydomain: 'companyDomain',
    domain: 'companyDomain',
    contact: 'contactEmail',
    contactemail: 'contactEmail',
    email: 'contactEmail',
  },
  tickets: {
    name: 'name',
    ticketname: 'name',
    ticket: 'name',
    subject: 'name',
    asunto: 'name',
    assunto: 'name',
    title: 'name',
    description: 'description',
    ticketdescription: 'description',
    descripcion: 'description',
    descricao: 'description',
    content: 'description',
    pipeline: 'pipeline',
    ticketpipeline: 'pipeline',
    stage: 'stage',
    ticketstatus: 'stage',
    status: 'stage',
    estado: 'stage',
    pipelinestage: 'stage',
    etapa: 'stage',
    priority: 'priority',
    prioridad: 'priority',
    prioridade: 'priority',
    source: 'source',
    ticketsource: 'source',
    fuente: 'source',
    origen: 'source',
    origem: 'source',
    owner: 'ownerEmail',
    owneremail: 'ownerEmail',
    ticketowner: 'ownerEmail',
    contact: 'contactEmail',
    contactemail: 'contactEmail',
    email: 'contactEmail',
    company: 'companyName',
    companyname: 'companyName',
    empresa: 'companyName',
    companydomain: 'companyDomain',
    domain: 'companyDomain',
  },
  activities: {
    activitytype: 'activityType',
    type: 'activityType',
    engagementtype: 'activityType',
    tipo: 'activityType',
    tipodeactividad: 'activityType',
    tipodeatividade: 'activityType',
    subject: 'subject',
    title: 'subject',
    asunto: 'subject',
    assunto: 'subject',
    titulo: 'subject',
    calltitle: 'subject',
    meetingname: 'subject',
    meetingtitle: 'subject',
    tasktitle: 'subject',
    emailsubject: 'subject',
    body: 'body',
    note: 'body',
    notes: 'body',
    notebody: 'body',
    nota: 'body',
    notas: 'body',
    description: 'body',
    descripcion: 'body',
    descricao: 'body',
    content: 'body',
    callnotes: 'body',
    meetingdescription: 'body',
    emailbody: 'body',
    date: 'activityDate',
    activitydate: 'activityDate',
    fecha: 'activityDate',
    data: 'activityDate',
    timestamp: 'activityDate',
    duedate: 'activityDate',
    meetingstarttime: 'activityDate',
    starttime: 'activityDate',
    status: 'taskStatus',
    taskstatus: 'taskStatus',
    estado: 'taskStatus',
    direction: 'direction',
    calldirection: 'direction',
    direccion: 'direction',
    direcao: 'direction',
    outcome: 'outcome',
    calloutcome: 'outcome',
    meetingoutcome: 'outcome',
    resultado: 'outcome',
    duration: 'duration',
    callduration: 'duration',
    calldurationhhmmss: 'duration',
    duracion: 'duration',
    duracao: 'duration',
    owner: 'ownerEmail',
    owneremail: 'ownerEmail',
    activityassignedto: 'ownerEmail',
    assignedto: 'ownerEmail',
    contact: 'contactEmail',
    contactemail: 'contactEmail',
    email: 'contactEmail',
    associatedcontact: 'contactEmail',
    contacto: 'contactEmail',
    contato: 'contactEmail',
    contactid: 'contactRecordId',
    contactrecordid: 'contactRecordId',
    associatedcontactid: 'contactRecordId',
    associatedcontactids: 'contactRecordId',
    company: 'companyName',
    companyname: 'companyName',
    associatedcompany: 'companyName',
    empresa: 'companyName',
    companydomain: 'companyDomain',
    domain: 'companyDomain',
    companyid: 'companyRecordId',
    companyrecordid: 'companyRecordId',
    associatedcompanyid: 'companyRecordId',
    associatedcompanyids: 'companyRecordId',
    deal: 'dealName',
    dealname: 'dealName',
    associateddeal: 'dealName',
    negocio: 'dealName',
    dealid: 'dealRecordId',
    dealrecordid: 'dealRecordId',
    associateddealid: 'dealRecordId',
    associateddealids: 'dealRecordId',
    activityid: 'recordId',
  },
};

export interface MappableCustomField {
  name: string;
  label: string;
  /** Propiedad de valor único (texto, número, url o teléfono): puede ser la clave del import. */
  unique?: boolean;
}

/** Campos destino válidos de una entidad, incluidos sus custom fields. */
export function importTargets(entity: ImportEntity, customFields: MappableCustomField[] = []): string[] {
  return [...IMPORT_FIELDS[entity], ...customFields.map((f) => `${CUSTOM_PREFIX}${f.name}`)];
}

/**
 * Auto-mapeo header → campo destino por alias; '' si no hay match. Los custom
 * fields se reconocen por name o label. Cada destino se usa una sola vez.
 */
export function guessMapping(
  headers: string[],
  entity: ImportEntity,
  customFields: MappableCustomField[] = [],
): string[] {
  const valid = new Set(IMPORT_FIELDS[entity]);
  const custom = new Map<string, string>();
  for (const f of customFields) {
    custom.set(normHeader(f.name), `${CUSTOM_PREFIX}${f.name}`);
    custom.set(normHeader(f.label), `${CUSTOM_PREFIX}${f.name}`);
  }
  const used = new Set<string>();
  return headers.map((h) => {
    const norm = normHeader(h);
    const entityHit = ENTITY_ALIASES[entity][norm];
    const generic = ALIASES[norm];
    // Propiedades de contacto que antes había que crear como propias (LinkedIn, Zip, State…): si el
    // workspace ya tiene una propia con ese nombre exacto, la columna sigue yendo a esa.
    const ownFirst = generic && NEW_BUILTINS.has(generic) ? custom.get(norm) : undefined;
    const hit =
      ownFirst ||
      (entityHit && valid.has(entityHit) ? entityHit : '') ||
      (generic && valid.has(generic) ? generic : '') ||
      custom.get(norm) ||
      '';
    if (!hit || used.has(hit)) return '';
    used.add(hit);
    return hit;
  });
}

/**
 * Preset "HubSpot export": nombres de columna exactos de los CSV que exporta
 * HubSpot (normalizados). null = columna que se ignora a propósito.
 */
export const HUBSPOT_COLUMNS: Record<ImportEntity, Record<string, string | null>> = {
  contacts: {
    recordid: null,
    firstname: 'firstName',
    lastname: 'lastName',
    email: 'email',
    phonenumber: 'phone',
    mobilephonenumber: 'mobilePhone',
    jobtitle: 'jobTitle',
    websiteurl: 'website',
    city: 'city',
    countryregion: 'country',
    country: 'country',
    streetaddress: 'streetAddress',
    stateregion: 'state',
    postalcode: 'postalCode',
    timezone: 'timeZone',
    linkedinurl: 'linkedinUrl',
    lifecyclestage: 'lifecycleStage',
    leadstatus: 'leadStatus',
    originalsource: 'source',
    originaltrafficsource: 'source',
    contactowner: 'ownerEmail',
    associatedcompany: 'companyName',
    companyname: 'companyName',
    createdate: null,
  },
  companies: {
    recordid: null,
    companyname: 'name',
    name: 'name',
    companydomainname: 'domain',
    industry: 'industry',
    numberofemployees: 'employees',
    phonenumber: 'phone',
    city: 'city',
    countryregion: 'country',
    lifecyclestage: 'lifecycleStage',
    companyowner: 'ownerEmail',
    websiteurl: 'website',
    annualrevenue: 'annualRevenue',
    type: 'companyType',
    streetaddress: 'streetAddress',
    stateregion: 'state',
    postalcode: 'postalCode',
    timezone: 'timeZone',
    parentcompany: 'parentCompanyName',
    createdate: null,
  },
  deals: {
    recordid: null,
    dealname: 'name',
    pipeline: 'pipeline',
    dealstage: 'stage',
    amount: 'amount',
    currency: 'currency',
    dealcurrencycode: 'currency',
    closedate: 'closeDate',
    dealowner: 'ownerEmail',
    priority: 'priority',
    dealdescription: 'description',
    associatedcompany: 'companyName',
    associatedcontact: 'contactEmail',
    dealtype: 'dealType',
    nextstep: 'nextStep',
    closedwonreason: 'wonReason',
    createdate: null,
  },
  // Export de tickets de HubSpot: "Ticket status" es la etapa del pipeline.
  tickets: {
    ticketid: null,
    recordid: null,
    ticketname: 'name',
    ticketdescription: 'description',
    ticketstatus: 'stage',
    pipeline: 'pipeline',
    priority: 'priority',
    source: 'source',
    ticketowner: 'ownerEmail',
    associatedcontact: 'contactEmail',
    associatedcompany: 'companyName',
    createdate: null,
    closedate: null,
  },
  // Exports de notas, llamadas, reuniones, tareas y emails de HubSpot (sus ids no son los nuestros).
  activities: {
    recordid: null,
    activityid: null,
    activitytype: 'activityType',
    activitydate: 'activityDate',
    notebody: 'body',
    calltitle: 'subject',
    callnotes: 'body',
    calldirection: 'direction',
    calloutcome: 'outcome',
    calldurationhhmmss: 'duration',
    callduration: 'duration',
    meetingname: 'subject',
    meetingdescription: 'body',
    meetingstarttime: 'activityDate',
    meetingoutcome: 'outcome',
    tasktitle: 'subject',
    tasknotes: 'body',
    duedate: 'activityDate',
    taskstatus: 'taskStatus',
    emailsubject: 'subject',
    emailbody: 'body',
    activityassignedto: 'ownerEmail',
    associatedcontact: 'contactEmail',
    associatedcompany: 'companyName',
    associateddeal: 'dealName',
    createdate: null,
  },
};

/**
 * Presets de exports de otros CRMs: nombres de columna normalizados de los CSV
 * que exporta cada uno. null = columna que se ignora a propósito.
 */
export const CSV_PRESETS = ['hubspot', 'salesforce', 'zoho', 'pipedrive', 'attio', 'close'] as const;
export type CsvPreset = (typeof CSV_PRESETS)[number];

/** Salesforce y Zoho exportan casi las mismas columnas (Account = empresa, Opportunity/Deal = deal). */
const SALESFORCE_COLUMNS: Partial<Record<ImportEntity, Record<string, string | null>>> = {
  contacts: {
    contactid: null,
    leadid: null,
    firstname: 'firstName',
    lastname: 'lastName',
    fullname: 'fullName',
    email: 'email',
    phone: 'phone',
    mobile: 'mobilePhone',
    mobilephone: 'mobilePhone',
    title: 'jobTitle',
    mailingcity: 'city',
    mailingcountry: 'country',
    mailingstreet: 'streetAddress',
    mailingstate: 'state',
    mailingstateprovince: 'state',
    mailingpostalcode: 'postalCode',
    mailingzippostalcode: 'postalCode',
    city: 'city',
    country: 'country',
    leadsource: 'source',
    leadstatus: 'leadStatus',
    contactowner: 'ownerEmail',
    leadowner: 'ownerEmail',
    owneremail: 'ownerEmail',
    accountname: 'companyName',
    company: 'companyName',
    website: 'website',
    createddate: null,
  },
  companies: {
    accountid: null,
    accountname: 'name',
    website: 'website',
    industry: 'industry',
    employees: 'employees',
    phone: 'phone',
    billingcity: 'city',
    billingcountry: 'country',
    billingstreet: 'streetAddress',
    billingstate: 'state',
    billingstateprovince: 'state',
    billingpostalcode: 'postalCode',
    billingzippostalcode: 'postalCode',
    annualrevenue: 'annualRevenue',
    type: 'companyType',
    accounttype: 'companyType',
    accountowner: 'ownerEmail',
    parentaccount: 'parentCompanyName',
    createddate: null,
  },
  deals: {
    opportunityid: null,
    opportunityname: 'name',
    dealname: 'name',
    stage: 'stage',
    amount: 'amount',
    opportunitycurrency: 'currency',
    currency: 'currency',
    closedate: 'closeDate',
    closingdate: 'closeDate',
    opportunityowner: 'ownerEmail',
    dealowner: 'ownerEmail',
    type: 'dealType',
    nextstep: 'nextStep',
    accountname: 'companyName',
    leadsource: 'source',
    description: 'description',
    contactemail: 'contactEmail',
    primarycontactemail: 'contactEmail',
    pipeline: 'pipeline',
    probability: null,
    createddate: null,
  },
};

// Sin tabla para un objeto (tickets en los que no son HubSpot): auto-detect.
const PRESET_COLUMNS: Record<CsvPreset, Partial<Record<ImportEntity, Record<string, string | null>>>> = {
  hubspot: HUBSPOT_COLUMNS,
  salesforce: SALESFORCE_COLUMNS,
  zoho: {
    contacts: { ...SALESFORCE_COLUMNS.contacts, recordid: null, secondaryemail: null, createdtime: null },
    companies: { ...SALESFORCE_COLUMNS.companies, recordid: null, createdtime: null },
    deals: { ...SALESFORCE_COLUMNS.deals, recordid: null, contactname: 'contactEmail', createdtime: null },
  },
  pipedrive: {
    contacts: {
      personid: null,
      personname: 'fullName',
      name: 'fullName',
      personfirstname: 'firstName',
      personlastname: 'lastName',
      personemail: 'email',
      personemailwork: 'email',
      emailwork: 'email',
      personphone: 'phone',
      personphonework: 'phone',
      phonework: 'phone',
      personjobtitle: 'jobTitle',
      personorganization: 'companyName',
      organization: 'companyName',
      personowner: 'ownerEmail',
      owner: 'ownerEmail',
      personlabel: null,
    },
    companies: {
      organizationid: null,
      organizationname: 'name',
      name: 'name',
      organizationwebsite: 'website',
      organizationindustry: 'industry',
      organizationaddress: null,
      organizationowner: 'ownerEmail',
      owner: 'ownerEmail',
      organizationnumberofemployees: 'employees',
    },
    deals: {
      dealid: null,
      dealtitle: 'name',
      title: 'name',
      dealvalue: 'amount',
      value: 'amount',
      dealcurrency: 'currency',
      dealpipeline: 'pipeline',
      dealstage: 'stage',
      dealexpectedclosedate: 'closeDate',
      dealowner: 'ownerEmail',
      dealorganization: 'companyName',
      dealcontactperson: 'contactEmail',
      dealstatus: null,
    },
  },
  attio: {
    contacts: {
      recordid: null,
      name: 'fullName',
      firstname: 'firstName',
      lastname: 'lastName',
      emailaddresses: 'email',
      phonenumbers: 'phone',
      jobtitle: 'jobTitle',
      company: 'companyName',
      primarylocation: 'city',
      owner: 'ownerEmail',
    },
    companies: {
      recordid: null,
      name: 'name',
      domains: 'domain',
      categories: 'industry',
      primarylocation: 'city',
      employeerange: null,
      owner: 'ownerEmail',
    },
    deals: {
      recordid: null,
      name: 'name',
      dealname: 'name',
      dealstage: 'stage',
      stage: 'stage',
      dealvalue: 'amount',
      value: 'amount',
      dealowner: 'ownerEmail',
      owner: 'ownerEmail',
      associatedcompany: 'companyName',
      associatedpeople: 'contactEmail',
    },
  },
  close: {
    contacts: {
      id: null,
      leadid: null,
      contactname: 'fullName',
      name: 'fullName',
      title: 'jobTitle',
      primaryemail: 'email',
      emails: 'email',
      primaryphone: 'phone',
      phones: 'phone',
      leadname: 'companyName',
      leadurl: null,
    },
    companies: {
      id: null,
      leadid: null,
      displayname: 'name',
      name: 'name',
      url: 'website',
      statuslabel: null,
      primaryaddresscity: 'city',
      primaryaddresscountry: 'country',
      leadowner: 'ownerEmail',
    },
    deals: {
      id: null,
      leadname: 'companyName',
      statuslabel: 'stage',
      pipelinename: 'pipeline',
      value: 'amount',
      valuecurrency: 'currency',
      datewon: 'closeDate',
      expecteddate: 'closeDate',
      username: 'ownerEmail',
      note: 'description',
      contactname: null,
      contactemail: 'contactEmail',
    },
  },
};

/**
 * Mapeo de un preset de CRM. Las columnas que el preset no conoce caen al
 * auto-detect (custom fields incluidos); cada destino se usa una sola vez.
 */
export function presetColumnsMapping(
  preset: CsvPreset,
  headers: string[],
  entity: ImportEntity,
  customFields: MappableCustomField[] = [],
): string[] {
  const fallback = guessMapping(headers, entity, customFields);
  const table = PRESET_COLUMNS[preset][entity] ?? {};
  const valid = new Set(IMPORT_FIELDS[entity]);
  const used = new Set<string>();
  const out = headers.map((h) => {
    const norm = normHeader(h);
    if (!(norm in table)) return undefined;
    const hit = table[norm];
    if (!hit || !valid.has(hit) || used.has(hit)) return '';
    used.add(hit);
    return hit;
  });
  return out.map((m, i) => {
    if (m !== undefined) return m;
    const f = fallback[i];
    if (!f || used.has(f)) return '';
    used.add(f);
    return f;
  });
}

/** Mapeo del preset HubSpot (atajo de presetColumnsMapping). */
export function hubspotMapping(
  headers: string[],
  entity: ImportEntity,
  customFields: MappableCustomField[] = [],
): string[] {
  return presetColumnsMapping('hubspot', headers, entity, customFields);
}

/**
 * Ajustes de una fila mapeada antes de mandarla: "Nombre completo" se parte en
 * nombre y apellido (si no vinieron aparte) y las celdas con varios emails o
 * dominios ("a@x.com, b@y.com", como exportan Attio y Close) quedan con el primero.
 */
export function finalizeRow(row: Record<string, string>): Record<string, string> {
  const out = { ...row };
  if (out.fullName !== undefined) {
    const parts = out.fullName.trim().split(/\s+/).filter(Boolean);
    if (!out.firstName && parts.length) out.firstName = parts[0];
    if (!out.lastName && parts.length > 1) out.lastName = parts.slice(1).join(' ');
    delete out.fullName;
  }
  for (const key of ['email', 'domain', 'companyDomain'] as const) {
    if (out[key]) out[key] = out[key].split(/[,;\s]+/).filter(Boolean)[0] ?? '';
  }
  return out;
}

/** Aplica un preset guardado ({ header: campo }) a los headers actuales. */
export function presetMapping(headers: string[], mapping: Record<string, string>, valid: string[]): string[] {
  const allowed = new Set(valid);
  const byNorm = new Map(Object.entries(mapping).map(([h, f]) => [normHeader(h), f]));
  return headers.map((h) => {
    const f = mapping[h] ?? byNorm.get(normHeader(h)) ?? '';
    return allowed.has(f) ? f : '';
  });
}

/** Mapeo actual como objeto { header: campo } (para guardar un preset). */
export function mappingToObject(headers: string[], mapping: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  headers.forEach((h, i) => {
    if (mapping[i]) out[h] = mapping[i];
  });
  return out;
}

// ---------- Varios objetos en un archivo ----------

/** Los objetos del import de varios objetos (lib/crm-import-multi.ts). */
export const MULTI_IMPORT_OBJECTS = ['contacts', 'companies', 'deals', 'tickets'] as const;
export type MultiImportObject = (typeof MULTI_IMPORT_OBJECTS)[number];

/** Prefijo de cada objeto en el mapeo: `contact.email`, `company.domain`, `deal.custom.x`. */
export const MULTI_IMPORT_PREFIX: Record<MultiImportObject, string> = { contacts: 'contact.', companies: 'company.', deals: 'deal.', tickets: 'ticket.' };

/** Columnas de vínculo que arma cada fila (el contacto y el deal van a la empresa y al contacto de la fila). */
const MULTI_LINK: Record<MultiImportObject, ReadonlySet<string>> = {
  contacts: new Set(['companyName', 'companyDomain']),
  companies: new Set(),
  deals: new Set(['companyName', 'companyDomain', 'contactEmail']),
  tickets: new Set(['companyName', 'companyDomain', 'contactEmail']),
};

/** Campos destino de un objeto en el import de varios objetos (con su prefijo), sin las columnas de vínculo. */
export function multiImportTargets(object: MultiImportObject, customFields: MappableCustomField[] = []): string[] {
  const prefix = MULTI_IMPORT_PREFIX[object];
  return importTargets(object, customFields)
    .filter((f) => !MULTI_LINK[object].has(f))
    .map((f) => `${prefix}${f}`);
}

/** De `deal.custom.x` → { object: 'deals', field: 'custom.x' }; null si no es de ningún objeto. */
export function splitMultiTarget(target: string): { object: MultiImportObject; field: string } | null {
  for (const object of MULTI_IMPORT_OBJECTS) {
    const prefix = MULTI_IMPORT_PREFIX[object];
    if (target.startsWith(prefix)) return { object, field: target.slice(prefix.length) };
  }
  return null;
}

/**
 * Auto-mapeo del import de varios objetos: cada columna va al objeto que nombra
 * ("Deal Name", "Company Domain Name", "Deal owner"); si no nombra ninguno, al
 * primero que la reconoce (contacto, empresa, deal). El nombre o el dominio de
 * la empresa desde un contacto o un deal es la empresa de la fila. Reconoce los
 * encabezados de los exports de HubSpot. Cada destino se usa una sola vez.
 */
export function guessMultiMapping(headers: string[], customFields: Partial<Record<MultiImportObject, MappableCustomField[]>> = {}): string[] {
  const guesses: Record<MultiImportObject, string[]> = {
    contacts: presetColumnsMapping('hubspot', headers, 'contacts', customFields.contacts ?? []),
    companies: presetColumnsMapping('hubspot', headers, 'companies', customFields.companies ?? []),
    deals: presetColumnsMapping('hubspot', headers, 'deals', customFields.deals ?? []),
    tickets: presetColumnsMapping('hubspot', headers, 'tickets', customFields.tickets ?? []),
  };
  const used = new Set<string>();
  return headers.map((h, i) => {
    const norm = normHeader(h);
    const named: MultiImportObject[] = norm.includes('deal')
      ? ['deals']
      : norm.includes('ticket')
        ? ['tickets']
        : norm.includes('company') || norm.includes('empresa')
          ? ['companies']
          : norm.includes('contact')
            ? ['contacts']
            : [];
    // Sin nombrar el objeto, una columna no va a los tickets (su nombre, prioridad o fuente serían los del deal o el contacto).
    const order: MultiImportObject[] = [...named, ...MULTI_IMPORT_OBJECTS.filter((o) => !named.includes(o) && o !== 'tickets')];
    for (const object of order) {
      const field = guesses[object][i];
      if (!field) continue;
      let target = '';
      if (object !== 'companies' && (field === 'companyName' || field === 'companyDomain')) {
        target = field === 'companyName' ? 'company.name' : 'company.domain';
      } else if (!MULTI_LINK[object].has(field)) {
        target = `${MULTI_IMPORT_PREFIX[object]}${field}`;
      }
      if (!target || used.has(target)) continue;
      used.add(target);
      return target;
    }
    return '';
  });
}

/** Una fila mapeada del import de varios objetos, lista para mandar: finalizeRow por objeto, con su prefijo. */
export function finalizeMultiRow(row: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const object of MULTI_IMPORT_OBJECTS) {
    const prefix = MULTI_IMPORT_PREFIX[object];
    const own: Record<string, string> = {};
    for (const [k, v] of Object.entries(row)) if (k.startsWith(prefix)) own[k.slice(prefix.length)] = v;
    for (const [k, v] of Object.entries(finalizeRow(own))) out[`${prefix}${k}`] = v;
  }
  return out;
}
