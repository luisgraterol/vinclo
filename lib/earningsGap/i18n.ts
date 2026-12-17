export type Lang = 'en' | 'es';
export const LANGS: Lang[] = ['en', 'es'];
export const CONSENT_VERSION = 'v1';

export type FieldName = 'listing' | 'phone' | 'name' | 'address' | 'consent';
export type ErrorCode = 'required' | 'invalid' | 'too_long';

export interface Strings {
  title: string;
  intro: string;
  eyebrow: string;
  listingLabel: string;
  listingPlaceholder: string;
  hintRoom: (id: string) => string;
  hintShort: string;
  hintName: string;
  phoneLabel: string;
  phoneHelp: string;
  preferenceLabel: string;
  preferenceOptions: { whatsapp: string; sms: string; call: string };
  countryLabel: string;
  nameLabel: string;
  optional: string;
  addressLabel: string;
  addressPlaceholder: string;
  consent: string;
  submit: string;
  sending: string;
  langLabel: string;
  errors: Record<FieldName, Partial<Record<ErrorCode, string>>>;
  submitError: string;
  whatsappFallback: string;
  thanksTitle: string;
  thanksBody: string;
  thanksBook: string;
  thanksWhatsapp: string;
  thanksBack: string;
}

export const STRINGS: Record<Lang, Strings> = {
  en: {
    eyebrow: 'Earnings Gap Analysis',
    title: 'Get your Earnings Gap Analysis',
    intro:
      'Paste the link to your Airbnb listing. We compare it with the top listings around you and send you the gap, free.',
    listingLabel: 'Airbnb listing link',
    listingPlaceholder: 'https://www.airbnb.com/rooms/…',
    hintRoom: id => `Listing found: rooms/${id}`,
    hintShort: 'Listing found: short link',
    hintName: "We'll look it up by name",
    phoneLabel: 'Phone',
    phoneHelp: "We'll reach you by WhatsApp, text or call.",
    preferenceLabel: 'How do you prefer we reach you?',
    preferenceOptions: { whatsapp: 'WhatsApp', sms: 'Text', call: 'Call' },
    countryLabel: 'Country code',
    nameLabel: 'Name',
    optional: 'optional',
    addressLabel: 'Property address',
    addressPlaceholder: 'Street, city, state',
    consent: 'I agree that Vinclo Management may contact me about my listing by call, text message or WhatsApp at this number.',
    submit: 'Send my listing',
    sending: 'Sending…',
    langLabel: 'Language',
    errors: {
      listing: {
        required: 'Paste the link to your Airbnb listing.',
        invalid: 'This does not look like an Airbnb link. Paste the link or the name of your listing.',
      },
      phone: {
        required: 'Enter your phone number.',
        invalid: 'Check your phone number. US numbers need 10 digits.',
      },
      name: { required: 'Enter your name.', too_long: 'Please use 80 characters or fewer.' },
      address: {
        required: 'Enter the property address.',
        too_long: 'Please use 200 characters or fewer.',
      },
      consent: { required: 'Please accept to continue.' },
    },
    submitError: 'We could not send your listing. Please try again, or send it to us on WhatsApp.',
    whatsappFallback: 'Send it on WhatsApp',
    thanksTitle: 'We have your listing',
    thanksBody: 'Within one business day you get your Earnings Gap Analysis.',
    thanksBook: 'Book a 20-minute walkthrough',
    thanksWhatsapp: 'Questions? Message us on WhatsApp',
    thanksBack: 'Back to home',
  },
  es: {
    eyebrow: 'Earnings Gap Analysis',
    title: 'Recibe tu Earnings Gap Analysis',
    intro:
      'Pega el link de tu anuncio de Airbnb. Lo comparamos con los mejores anuncios de tu zona y te enviamos la diferencia, gratis.',
    listingLabel: 'Link de tu anuncio de Airbnb',
    listingPlaceholder: 'https://www.airbnb.com/rooms/…',
    hintRoom: id => `Anuncio encontrado: rooms/${id}`,
    hintShort: 'Anuncio encontrado: link corto',
    hintName: 'Lo buscaremos por nombre',
    phoneLabel: 'Teléfono',
    phoneHelp: 'Te contactamos por WhatsApp, mensaje de texto o llamada.',
    preferenceLabel: '¿Cómo prefieres que te contactemos?',
    preferenceOptions: { whatsapp: 'WhatsApp', sms: 'Mensaje de texto', call: 'Llamada' },
    countryLabel: 'Código de país',
    nameLabel: 'Nombre',
    optional: 'opcional',
    addressLabel: 'Dirección de la propiedad',
    addressPlaceholder: 'Calle, ciudad, estado',
    consent: 'Acepto que Vinclo Management me contacte sobre mi anuncio por llamada, mensaje de texto o WhatsApp a este número.',
    submit: 'Enviar mi anuncio',
    sending: 'Enviando…',
    langLabel: 'Idioma',
    errors: {
      listing: {
        required: 'Pega el link de tu anuncio de Airbnb.',
        invalid: 'Esto no parece un link de Airbnb. Pega el link o el nombre de tu anuncio.',
      },
      phone: {
        required: 'Ingresa tu teléfono.',
        invalid: 'Revisa tu teléfono. Los números de EE. UU. tienen 10 dígitos.',
      },
      name: { required: 'Ingresa tu nombre.', too_long: 'Usa 80 caracteres o menos.' },
      address: {
        required: 'Ingresa la dirección de la propiedad.',
        too_long: 'Usa 200 caracteres o menos.',
      },
      consent: { required: 'Acepta para continuar.' },
    },
    submitError: 'No pudimos enviar tu anuncio. Intenta de nuevo, o envíanoslo por WhatsApp.',
    whatsappFallback: 'Enviar por WhatsApp',
    thanksTitle: 'Recibimos tu anuncio',
    thanksBody: 'En un día hábil recibes tu Earnings Gap Analysis.',
    thanksBook: 'Agenda una visita guiada de 20 minutos',
    thanksWhatsapp: '¿Preguntas? Escríbenos por WhatsApp',
    thanksBack: 'Volver al inicio',
  },
};

export function isLang(value: unknown): value is Lang {
  return value === 'en' || value === 'es';
}

export function consentText(lang: Lang): string {
  return STRINGS[lang].consent;
}

export function pickLang(param: string | undefined, acceptLanguage: string | null | undefined): Lang {
  if (isLang(param)) return param;
  return (acceptLanguage ?? '').trim().toLowerCase().startsWith('es') ? 'es' : 'en';
}
