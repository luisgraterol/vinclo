import { MARKETS, addressLine, type Lang, type Owner, type Property } from './model';
import { clock, type Onboarding } from './onboarding';

// Owner-facing onboarding messages (Onboarding Playbook scripts). Known values are filled in;
// anything we cannot know yet stays as [bracketed] text for Rafael to complete before sending.

export interface Message {
  key: string;
  title: string;
  when: string;
  channel: string;
  subject?: Record<Lang, string>;
  body: Record<Lang, string>;
}

const MESSAGES: Message[] = [
  {
    key: 'welcome',
    title: 'Welcome and 14-day timeline',
    when: 'Within 24 h of signing',
    channel: 'Email with the timeline and Intake PDFs, plus a WhatsApp heads-up',
    subject: { en: 'Welcome to Vinclo: your 14-day timeline', es: 'Bienvenido a Vinclo: su cronograma de 14 días' },
    body: {
      en: "Welcome aboard, {name}. Attached is your 14-day timeline: your slot opens on {slotDate} and we aim to be live before day 14. Two things from you, about 30 minutes in total: 1) the intake form (attached), 2) a 15-minute access call on your phone to add us as co-host: [time A] or [time B] ({zone})? Every step after that is on us. You'll hear from me every day until launch.",
      es: 'Bienvenido, {name}. Le adjunto su cronograma de 14 días: su cupo abre el {slotDate} y apuntamos a estar publicados antes del día 14. Dos cosas de su parte, unos 30 minutos en total: 1) el formulario de información (adjunto), 2) una llamada de 15 minutos desde su teléfono para agregarnos como co-host: ¿[horario A] o [horario B] ({zone})? Todo lo demás corre por nuestra cuenta. Sabrá de mí todos los días hasta el lanzamiento.',
    },
  },
  {
    key: 'permissions',
    title: 'Permissions Map before the access call',
    when: 'At least 1 day before the access call',
    channel: 'Email with the D04 PDF',
    body: {
      en: 'Hi {name}, ahead of our call on [date] at [time] ({zone}), here is the one page that shows exactly what co-host access lets us do, what it never reaches, and what always needs your OK. Please have the Airbnb app updated on your phone and know who receives your 2-step verification codes. See you on [date].',
      es: 'Hola {name}, antes de nuestra llamada del [fecha] a las [hora] ({zone}), le envío la página que muestra exactamente qué nos permite hacer el acceso de co-host, a qué nunca llega y qué siempre necesita su aprobación. Por favor tenga la app de Airbnb actualizada en su teléfono y sepa quién recibe sus códigos de verificación. Hablamos el [fecha].',
    },
  },
  {
    key: 'readiness',
    title: 'Readiness Assessment',
    when: 'Within 48 h of slot opening',
    channel: 'Email with the D09 PDF, plus a WhatsApp heads-up',
    subject: { en: 'Your Readiness Assessment: {property}', es: 'Su Readiness Assessment: {property}' },
    body: {
      en: 'Hi {name}, attached is your Readiness Assessment. List A is what the property needs before the first guest (the reason is on every line). List B is what the listings around yours offer and yours doesn\'t; every item there is optional. Everything is at cost with receipts, and nothing is bought until you approve it. Mark what you approve, sign page 4 and choose how to fund it by [date, 3 business days], so we stay on track for {launchDate}. Happy to walk you through it in 10 minutes if that\'s easier.',
      es: 'Hola {name}, le adjunto su Readiness Assessment. La Lista A es lo que la propiedad necesita antes del primer huésped (cada línea dice por qué). La Lista B es lo que ofrecen los anuncios alrededor del suyo y el suyo no; todo ahí es opcional. Todo va al costo con recibos y no se compra nada hasta que usted lo apruebe. Marque lo que aprueba, firme la página 4 y elija cómo pagarlo antes del [fecha, 3 días hábiles], así seguimos en camino para el {launchDate}. Si prefiere, se lo explico en 10 minutos.',
    },
  },
  {
    key: 'reminder',
    title: 'Readiness approval reminder (day +1)',
    when: '1 business day after sending the Readiness',
    channel: 'WhatsApp',
    body: {
      en: 'Hi {name}, any questions on the Readiness Assessment? Approving by [date] keeps your launch on {launchDate}.',
      es: 'Hola {name}, ¿alguna pregunta sobre el Readiness Assessment? Si lo aprueba antes del [fecha], mantenemos el lanzamiento para el {launchDate}.',
    },
  },
  {
    key: 'pause',
    title: 'Clock pause notice',
    when: 'The same day a pause starts',
    channel: 'WhatsApp and email',
    body: {
      en: "Hi {name}, we haven't received [what we are waiting for] yet, so the 14-day clock is paused from today, as set in your agreement. As soon as it arrives we pick up where we left off, and your new launch date will be {launchDate}.",
      es: 'Hola {name}, todavía no hemos recibido [lo que esperamos], así que el reloj de 14 días queda en pausa desde hoy, como dice su acuerdo. Apenas lo recibamos seguimos donde quedamos, y su nueva fecha de lanzamiento sería el {launchDate}.',
    },
  },
  {
    key: 'preview',
    title: 'Listing preview for approval',
    when: 'Days 11 to 12',
    channel: 'Email, plus a WhatsApp heads-up',
    body: {
      en: 'Hi {name}, your rebuilt listing is ready: [link or screenshots]. New photos, title, description and amenities, all checked against the listings it competes with. Reply "approved" and it goes live on [date], or tell me anything you\'d like changed.',
      es: 'Hola {name}, su anuncio renovado está listo: [link o capturas]. Fotos nuevas, título, descripción y amenidades, revisados contra los anuncios con los que compite. Responda "aprobado" y sale publicado el [fecha], o dígame cualquier cambio que quiera.',
    },
  },
  {
    key: 'golive',
    title: 'Go-live and referral ask',
    when: 'Launch day',
    channel: 'WhatsApp and email',
    body: {
      en: "{name}, you're live: [link]. From here we price it every day, answer every guest and handle every turnover. Your first Friday File arrives this Friday. One favor: if you know another owner who'd want the same, introduce us. When they sign, your next month is at 10% instead of 20%.",
      es: '{name}, ya está publicado: [link]. Desde ahora ajustamos el precio cada día, respondemos a cada huésped y nos encargamos de cada limpieza. Su primer Friday File le llega este viernes. Un favor: si conoce a otro propietario que quiera lo mismo, preséntenos. Cuando firme, su siguiente mes va al 10% en vez del 20%.',
    },
  },
];

const fmt = (d?: string) => (d ? d : '[date]');

export interface RenderedMessage extends Omit<Message, 'subject' | 'body'> {
  subject?: string;
  body: string;
}

/** Messages for a property, in the owner's language, with the known values filled in. */
export function messagesFor(o: Onboarding, owner: Owner, prop: Property, today: string): RenderedMessage[] {
  const c = clock(o, today);
  const { city } = MARKETS[prop.market];
  const vars: Record<string, string> = {
    zone: owner.lang === 'es' ? `hora de ${city}` : `${city} time`, // call times are typed by hand
    name: owner.firstName || '[name]',
    property: addressLine(prop),
    slotDate: fmt(o.milestones.slotOpened),
    launchDate: fmt(c.deadline),
  };
  const fill = (s: string) => s.replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`);
  return MESSAGES.map(({ subject, body, ...rest }) => ({
    ...rest,
    subject: subject ? fill(subject[owner.lang]) : undefined,
    body: fill(body[owner.lang]),
  }));
}
