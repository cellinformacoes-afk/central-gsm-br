/**
 * Paises aceitos no cadastro: DDI do telefone + documento de identificacao de cada pais.
 * Brasil valida o CPF de verdade. Nos outros paises valida o formato/quantidade de digitos
 * e, quando o documento tem digito verificador publico (DNI/NIE, NIF, RUT, CI, Cedula, CURP), confere ele tambem.
 */

export interface Country {
  code: string;          // ISO (BR, PT, ES...)
  name: string;
  flag: string;
  dial: string;          // DDI sem o "+"
  docLabel: string;      // nome do documento
  docPlaceholder: string;
  docHint: string;
  phoneMin: number;      // digitos do telefone SEM o DDI
  phoneMax: number;
  phonePlaceholder: string;
  keepLeadingZero?: boolean;
  normalizeDoc: (raw: string) => string;
  validateDoc: (doc: string) => boolean;
}

const onlyDigits = (s: string) => String(s || '').replace(/\D/g, '');
const alnumUpper = (s: string) => String(s || '').toUpperCase().replace(/[^A-Z0-9Ñ]/g, '');

export function isValidCPF(raw: string): boolean {
  const cpf = onlyDigits(raw);
  if (cpf.length !== 11 || /^(\d)\1{10}$/.test(cpf)) return false;
  const calc = (len: number) => {
    let sum = 0;
    for (let i = 0; i < len; i++) sum += Number(cpf[i]) * (len + 1 - i);
    const r = (sum * 10) % 11;
    return r === 10 ? 0 : r;
  };
  return calc(9) === Number(cpf[9]) && calc(10) === Number(cpf[10]);
}

// Portugal - NIF (9 digitos, digito de controle mod 11)
function isValidNIF(nif: string): boolean {
  if (!/^[1235689]\d{8}$/.test(nif) && !/^(45|70|71|72|74|75|77|79)\d{7}$/.test(nif)) return false;
  let sum = 0;
  for (let i = 0; i < 8; i++) sum += Number(nif[i]) * (9 - i);
  let check = 11 - (sum % 11);
  if (check >= 10) check = 0;
  return check === Number(nif[8]);
}

// Espanha - DNI (8 digitos + letra) ou NIE (X/Y/Z + 7 digitos + letra)
function isValidDNIorNIE(doc: string): boolean {
  const letters = 'TRWAGMYFPDXBNJZSQVHLCKE';
  let m = doc.match(/^(\d{8})([A-Z])$/);
  if (m) return letters[Number(m[1]) % 23] === m[2];
  m = doc.match(/^([XYZ])(\d{7})([A-Z])$/);
  if (m) {
    const num = Number(String('XYZ'.indexOf(m[1])) + m[2]);
    return letters[num % 23] === m[3];
  }
  return false;
}

// Chile - RUT/RUN (7 ou 8 digitos + digito verificador 0-9 ou K)
function isValidRUT(doc: string): boolean {
  const m = doc.match(/^(\d{7,8})([0-9K])$/);
  if (!m) return false;
  let sum = 0, mul = 2;
  for (let i = m[1].length - 1; i >= 0; i--) {
    sum += Number(m[1][i]) * mul;
    mul = mul === 7 ? 2 : mul + 1;
  }
  const r = 11 - (sum % 11);
  const dv = r === 11 ? '0' : r === 10 ? 'K' : String(r);
  return dv === m[2];
}

// Uruguai - Cedula de Identidad (7 ou 8 digitos, ultimo e verificador)
function isValidUYCI(doc: string): boolean {
  if (!/^\d{7,8}$/.test(doc)) return false;
  const base = doc.slice(0, -1).padStart(7, '0');
  const w = [2, 9, 8, 7, 6, 3, 4];
  let sum = 0;
  for (let i = 0; i < 7; i++) sum += Number(base[i]) * w[i];
  return (10 - (sum % 10)) % 10 === Number(doc[doc.length - 1]);
}

// Equador - Cedula (10 digitos, provincia 01-24/30, verificador mod 10)
function isValidECCedula(doc: string): boolean {
  if (!/^\d{10}$/.test(doc)) return false;
  const prov = Number(doc.slice(0, 2));
  if (!((prov >= 1 && prov <= 24) || prov === 30) || Number(doc[2]) > 5) return false;
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    let p = Number(doc[i]) * (i % 2 === 0 ? 2 : 1);
    if (p > 9) p -= 9;
    sum += p;
  }
  return (10 - (sum % 10)) % 10 === Number(doc[9]);
}

// Mexico - CURP (18 caracteres). Confere so o formato: alguns CURPs reais nao batem o digito verificador.
function isValidCURP(doc: string): boolean {
  return /^[A-Z][AEIOUX][A-Z]{2}\d{6}[HMX][A-Z]{2}[B-DF-HJ-NP-TV-ZÑ]{3}[A-Z0-9]\d$/.test(doc);
}

const digitsRange = (min: number, max: number) => (d: string) => new RegExp(`^\\d{${min},${max}}$`).test(d);

export const COUNTRIES: Country[] = [
  {
    code: 'BR', name: 'Brasil', flag: '🇧🇷', dial: '55',
    docLabel: 'CPF', docPlaceholder: '000.000.000-00', docHint: 'CPF válido da Receita Federal',
    phoneMin: 10, phoneMax: 11, phonePlaceholder: '(11) 98765-4321',
    normalizeDoc: onlyDigits, validateDoc: isValidCPF,
  },
  {
    code: 'PT', name: 'Portugal', flag: '🇵🇹', dial: '351',
    docLabel: 'NIF', docPlaceholder: '123456789', docHint: 'Número de Identificação Fiscal (9 dígitos)',
    phoneMin: 9, phoneMax: 9, phonePlaceholder: '912 345 678',
    normalizeDoc: onlyDigits, validateDoc: isValidNIF,
  },
  {
    code: 'ES', name: 'Espanha', flag: '🇪🇸', dial: '34',
    docLabel: 'DNI / NIE', docPlaceholder: '12345678Z ou X1234567L', docHint: 'DNI (8 números + letra) ou NIE (X/Y/Z + 7 números + letra)',
    phoneMin: 9, phoneMax: 9, phonePlaceholder: '612 345 678',
    normalizeDoc: alnumUpper, validateDoc: isValidDNIorNIE,
  },
  {
    code: 'CL', name: 'Chile', flag: '🇨🇱', dial: '56',
    docLabel: 'RUT', docPlaceholder: '12.345.678-5', docHint: 'RUT/RUN com dígito verificador (0-9 ou K)',
    phoneMin: 9, phoneMax: 9, phonePlaceholder: '9 1234 5678',
    normalizeDoc: alnumUpper, validateDoc: isValidRUT,
  },
  {
    code: 'AR', name: 'Argentina', flag: '🇦🇷', dial: '54',
    docLabel: 'DNI', docPlaceholder: '12345678', docHint: 'DNI (7 ou 8 números)',
    phoneMin: 10, phoneMax: 11, phonePlaceholder: '9 11 2345 6789',
    normalizeDoc: onlyDigits, validateDoc: digitsRange(7, 8),
  },
  {
    code: 'UY', name: 'Uruguai', flag: '🇺🇾', dial: '598',
    docLabel: 'Cédula de Identidad', docPlaceholder: '1.234.567-2', docHint: 'CI (7 ou 8 números, com dígito verificador)',
    phoneMin: 8, phoneMax: 8, phonePlaceholder: '94 123 456',
    normalizeDoc: onlyDigits, validateDoc: isValidUYCI,
  },
  {
    code: 'PY', name: 'Paraguai', flag: '🇵🇾', dial: '595',
    docLabel: 'Cédula de Identidad', docPlaceholder: '1234567', docHint: 'CI (5 a 8 números)',
    phoneMin: 9, phoneMax: 9, phonePlaceholder: '981 123 456',
    normalizeDoc: onlyDigits, validateDoc: digitsRange(5, 8),
  },
  {
    code: 'BO', name: 'Bolívia', flag: '🇧🇴', dial: '591',
    docLabel: 'Cédula de Identidad', docPlaceholder: '1234567', docHint: 'CI (5 a 10 números)',
    phoneMin: 8, phoneMax: 8, phonePlaceholder: '7123 4567',
    normalizeDoc: (s) => onlyDigits(s), validateDoc: digitsRange(5, 10),
  },
  {
    code: 'PE', name: 'Peru', flag: '🇵🇪', dial: '51',
    docLabel: 'DNI', docPlaceholder: '12345678', docHint: 'DNI (8 números)',
    phoneMin: 9, phoneMax: 9, phonePlaceholder: '912 345 678',
    normalizeDoc: onlyDigits, validateDoc: digitsRange(8, 8),
  },
  {
    code: 'CO', name: 'Colômbia', flag: '🇨🇴', dial: '57',
    docLabel: 'Cédula de Ciudadanía', docPlaceholder: '1234567890', docHint: 'Cédula (6 a 10 números)',
    phoneMin: 10, phoneMax: 10, phonePlaceholder: '312 345 6789',
    normalizeDoc: onlyDigits, validateDoc: digitsRange(6, 10),
  },
  {
    code: 'EC', name: 'Equador', flag: '🇪🇨', dial: '593',
    docLabel: 'Cédula de Identidad', docPlaceholder: '1712345678', docHint: 'Cédula (10 números, com dígito verificador)',
    phoneMin: 9, phoneMax: 9, phonePlaceholder: '99 123 4567',
    normalizeDoc: onlyDigits, validateDoc: isValidECCedula,
  },
  {
    code: 'VE', name: 'Venezuela', flag: '🇻🇪', dial: '58',
    docLabel: 'Cédula de Identidad', docPlaceholder: '12345678', docHint: 'Cédula (6 a 9 números)',
    phoneMin: 10, phoneMax: 10, phonePlaceholder: '412 123 4567',
    normalizeDoc: onlyDigits, validateDoc: digitsRange(6, 9),
  },
  {
    code: 'MX', name: 'México', flag: '🇲🇽', dial: '52',
    docLabel: 'CURP', docPlaceholder: 'GAPA900101HDFRRL08', docHint: 'CURP (18 letras e números)',
    phoneMin: 10, phoneMax: 10, phonePlaceholder: '55 1234 5678',
    normalizeDoc: alnumUpper, validateDoc: isValidCURP,
  },
  {
    code: 'US', name: 'Estados Unidos', flag: '🇺🇸', dial: '1',
    docLabel: 'Passaporte', docPlaceholder: 'A12345678', docHint: 'Número do passaporte (6 a 9 letras/números)',
    phoneMin: 10, phoneMax: 10, phonePlaceholder: '(201) 555-0123',
    normalizeDoc: alnumUpper, validateDoc: (d) => /^[A-Z0-9]{6,9}$/.test(d),
  },
  {
    code: 'IT', name: 'Itália', flag: '🇮🇹', dial: '39',
    docLabel: 'Codice Fiscale', docPlaceholder: 'RSSMRA85T10A562S', docHint: 'Codice Fiscale (16 letras e números)',
    phoneMin: 9, phoneMax: 11, phonePlaceholder: '312 345 6789', keepLeadingZero: true,
    normalizeDoc: alnumUpper,
    validateDoc: (d) => /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/.test(d),
  },
  {
    code: 'AO', name: 'Angola', flag: '🇦🇴', dial: '244',
    docLabel: 'Bilhete de Identidade', docPlaceholder: '004567891LA042', docHint: 'BI (9 números + 2 letras + 3 números)',
    phoneMin: 9, phoneMax: 9, phonePlaceholder: '923 456 789',
    normalizeDoc: alnumUpper, validateDoc: (d) => /^\d{9}[A-Z]{2}\d{3}$/.test(d),
  },
  {
    code: 'MZ', name: 'Moçambique', flag: '🇲🇿', dial: '258',
    docLabel: 'Bilhete de Identidade', docPlaceholder: '110100123456A', docHint: 'BI (12 números + 1 letra)',
    phoneMin: 9, phoneMax: 9, phonePlaceholder: '84 123 4567',
    normalizeDoc: alnumUpper, validateDoc: (d) => /^\d{12}[A-Z]$/.test(d),
  },
  {
    code: 'XX', name: 'Outro país', flag: '🌎', dial: '',
    docLabel: 'Passaporte / Documento', docPlaceholder: 'Número do passaporte', docHint: 'Passaporte ou documento nacional (6 a 20 letras/números)',
    phoneMin: 6, phoneMax: 14, phonePlaceholder: 'Número sem o código do país',
    normalizeDoc: alnumUpper, validateDoc: (d) => /^[A-Z0-9]{6,20}$/.test(d),
  },
];

export const getCountry = (code?: string) => COUNTRIES.find((c) => c.code === code) || COUNTRIES[0];

/**
 * Valida o telefone. Retorna em formato internacional (+DDI + numero) ou null.
 * customDial: DDI digitado quando o pais e "Outro".
 */
export function normalizePhone(country: Country, raw: string, customDial?: string): string | null {
  const dial = country.code === 'XX' ? onlyDigits(customDial || '') : country.dial;
  if (!dial || dial.length > 4) return null;
  let d = onlyDigits(raw);
  // Se a pessoa digitou o DDI junto, remove
  if (d.startsWith(dial) && d.length - dial.length >= country.phoneMin) d = d.slice(dial.length);
  if (!country.keepLeadingZero) d = d.replace(/^0+/, '');
  if (d.length < country.phoneMin || d.length > country.phoneMax) return null;
  if (country.code === 'BR') {
    const ddd = Number(d.slice(0, 2));
    if (ddd < 11 || ddd > 99) return null;
    if (d.length === 11 && d[2] !== '9') return null;
  }
  return `+${dial}${d}`;
}

/** Valida o documento do pais. Retorna o documento normalizado ou null. */
export function normalizeDocument(country: Country, raw: string): string | null {
  const doc = country.normalizeDoc(raw);
  return doc && country.validateDoc(doc) ? doc : null;
}

/* ------------------------------------------------------------------ */
/* Tipos de documento que o cliente escolhe (bolinhas no cadastro)     */
/* ------------------------------------------------------------------ */

export interface DocType {
  id: string;
  label: string;
  placeholder: string;
  hint: string;
  normalize: (raw: string) => string;
  /** country = pais escolhido (algumas cedulas tem verificador diferente por pais) */
  validate: (doc: string, country: string) => boolean;
}

export const DOC_TYPES: DocType[] = [
  {
    id: 'CPF', label: 'CPF', placeholder: '000.000.000-00', hint: 'CPF válido da Receita Federal (Brasil)',
    normalize: onlyDigits, validate: (d) => isValidCPF(d),
  },
  {
    id: 'NIF', label: 'NIF', placeholder: '123456789', hint: 'Número de Identificação Fiscal de Portugal (9 dígitos)',
    normalize: onlyDigits, validate: (d) => isValidNIF(d),
  },
  {
    id: 'DNI_ES', label: 'DNI / NIE', placeholder: '12345678Z ou X1234567L', hint: 'Espanha: DNI (8 números + letra) ou NIE (X/Y/Z + 7 números + letra)',
    normalize: alnumUpper, validate: (d) => isValidDNIorNIE(d),
  },
  {
    id: 'RUT', label: 'RUT', placeholder: '12.345.678-5', hint: 'Chile: RUT/RUN com dígito verificador (0-9 ou K)',
    normalize: alnumUpper, validate: (d) => isValidRUT(d),
  },
  {
    id: 'DNI', label: 'DNI', placeholder: '12345678', hint: 'Argentina / Peru: DNI (7 ou 8 números)',
    normalize: onlyDigits, validate: (d) => /^\d{7,8}$/.test(d),
  },
  {
    id: 'CEDULA', label: 'Cédula de Identidade', placeholder: '1234567', hint: 'Cédula de Identidad / Ciudadanía (5 a 10 números)',
    normalize: onlyDigits,
    validate: (d, c) => (c === 'UY' ? isValidUYCI(d) : c === 'EC' ? isValidECCedula(d) : /^\d{5,10}$/.test(d)),
  },
  {
    id: 'BI', label: 'Bilhete de Identidade', placeholder: '004567891LA042', hint: 'Angola: 9 números + 2 letras + 3 números · Moçambique: 12 números + 1 letra',
    normalize: alnumUpper, validate: (d) => /^\d{9}[A-Z]{2}\d{3}$/.test(d) || /^\d{12}[A-Z]$/.test(d),
  },
  {
    id: 'CURP', label: 'CURP', placeholder: 'GAPA900101HDFRRL08', hint: 'México: CURP (18 letras e números)',
    normalize: alnumUpper, validate: (d) => isValidCURP(d),
  },
  {
    id: 'CF', label: 'Codice Fiscale', placeholder: 'RSSMRA85T10A562S', hint: 'Itália: Codice Fiscale (16 letras e números)',
    normalize: alnumUpper,
    validate: (d) => /^[A-Z]{6}[0-9LMNPQRSTUV]{2}[ABCDEHLMPRST][0-9LMNPQRSTUV]{2}[A-Z][0-9LMNPQRSTUV]{3}[A-Z]$/.test(d),
  },
  {
    id: 'PASSAPORTE', label: 'Passaporte', placeholder: 'A12345678', hint: 'Número do passaporte (6 a 20 letras/números)',
    normalize: alnumUpper, validate: (d) => /^[A-Z0-9]{6,20}$/.test(d),
  },
];

const COUNTRY_DEFAULT_DOC: Record<string, string> = {
  BR: 'CPF', PT: 'NIF', ES: 'DNI_ES', CL: 'RUT', AR: 'DNI', PE: 'DNI',
  UY: 'CEDULA', PY: 'CEDULA', BO: 'CEDULA', CO: 'CEDULA', EC: 'CEDULA', VE: 'CEDULA',
  MX: 'CURP', IT: 'CF', AO: 'BI', MZ: 'BI', US: 'PASSAPORTE', XX: 'PASSAPORTE',
};

export const getDocType = (id?: string) => DOC_TYPES.find((d) => d.id === id) || DOC_TYPES[0];
export const defaultDocFor = (countryCode: string) => COUNTRY_DEFAULT_DOC[countryCode] || 'PASSAPORTE';

/** Quais documentos aparecem como opcao: brasileiro so CPF; estrangeiro pode escolher qualquer um. */
export const docTypesFor = (countryCode: string) =>
  countryCode === 'BR' ? DOC_TYPES.filter((d) => d.id === 'CPF') : DOC_TYPES;

/** Valida o documento escolhido. Retorna normalizado ou null. */
export function normalizeDocByType(docTypeId: string, raw: string, countryCode: string): string | null {
  const t = getDocType(docTypeId);
  const doc = t.normalize(raw);
  if (!doc || !t.validate(doc, countryCode)) return null;
  if (t.id !== 'CPF' && looksFake(doc)) return null;
  return doc;
}

/**
 * Barra numeros claramente inventados nos documentos estrangeiros:
 * todos os digitos iguais (1111111) ou sequencia (1234567 / 9876543).
 */
export function looksFake(doc: string): boolean {
  const digits = doc.replace(/\D/g, '');
  if (digits.length < 5) return false;
  if (/^(\d)\1+$/.test(digits)) return true;
  let up = true, down = true;
  for (let i = 1; i < digits.length; i++) {
    const diff = (Number(digits[i]) - Number(digits[i - 1]) + 10) % 10;
    if (diff !== 1) up = false;
    if (diff !== 9) down = false;
  }
  return up || down;
}

/** Descobre o pais a partir de um telefone ja salvo (+DDI...) ou do pais salvo no cadastro. */
export function countryFromPhone(phone?: string | null, savedCountry?: string | null): string {
  if (savedCountry && COUNTRIES.some((c) => c.code === savedCountry)) return savedCountry;
  const p = String(phone || '');
  if (!p || !p.startsWith('+')) return 'BR';
  const digits = p.slice(1);
  // DDI mais longo primeiro (ex: 351 antes de 35)
  const match = COUNTRIES.filter((c) => c.dial).sort((a, b) => b.dial.length - a.dial.length).find((c) => digits.startsWith(c.dial));
  return match?.code || 'XX';
}
