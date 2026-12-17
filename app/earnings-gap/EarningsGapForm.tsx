'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { SITE } from '@/lib/content/site';
import {
  CONTACT_PREFERENCES,
  COUNTRY_CODES,
  DEFAULT_COUNTRY_CODE,
  LANGS,
  STRINGS,
  parseListing,
  validateSubmission,
  type FieldName,
  type ContactPreference,
  type Lang,
} from '@/lib/earningsGap';
import styles from './EarningsGap.module.css';

interface Props {
  initialLang: Lang;
  refId: string | null;
}

type Errors = Partial<Record<FieldName, string>>;

export default function EarningsGapForm({ initialLang, refId }: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [lang, setLang] = useState<Lang>(initialLang);
  const [listing, setListing] = useState('');
  const [countryCode, setCountryCode] = useState(DEFAULT_COUNTRY_CODE);
  const [phone, setPhone] = useState('');
  const [contactPreference, setContactPreference] = useState<ContactPreference | null>(null);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [consent, setConsent] = useState(false);
  const [company, setCompany] = useState('');
  const [errors, setErrors] = useState<Errors>({});
  const [sending, setSending] = useState(false);
  const [failed, setFailed] = useState(false);
  const startedAt = useRef(0);

  useEffect(() => {
    startedAt.current = Date.now();
  }, []);

  const t = STRINGS[lang];
  const parsed = listing.trim() ? parseListing(listing) : null;
  const hint = !parsed
    ? null
    : parsed.kind === 'name'
      ? t.hintName
      : parsed.kind === 'short'
        ? t.hintShort
        : t.hintRoom(parsed.kind === 'rooms' ? `${parsed.id}` : `h/${parsed.id}`);

  function switchLang(next: Lang) {
    setLang(next);
    const params = new URLSearchParams(searchParams.toString());
    params.set('lang', next);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (sending) return;
    setFailed(false);
    const payload = { lang, ref: refId, listing, countryCode, phone, contactPreference, name, address, consent };
    const result = validateSubmission(payload);
    if (!result.ok) {
      const next: Errors = {};
      for (const [field, code] of Object.entries(result.errors)) {
        next[field as FieldName] = t.errors[field as FieldName][code] ?? '';
      }
      setErrors(next);
      const firstField = (['listing', 'phone', 'name', 'address', 'consent'] as FieldName[]).find(f => next[f]);
      if (firstField) document.getElementById(`eg-${firstField}`)?.focus();
      return;
    }
    setErrors({});
    setSending(true);
    try {
      const res = await fetch('/api/earnings-gap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, company, startedAt: startedAt.current }),
      });
      if (res.status === 202) {
        router.push(`/earnings-gap/thanks?lang=${lang}`);
        return;
      }
      setFailed(true);
    } catch {
      setFailed(true);
    }
    setSending(false);
  }

  const err = (f: FieldName) => ({
    'aria-invalid': errors[f] ? true : undefined,
    'aria-describedby': errors[f] ? `eg-${f}-error` : undefined,
  });
  const fieldError = (f: FieldName) =>
    errors[f] ? (
      <p id={`eg-${f}-error`} className={styles.error} role="alert">{errors[f]}</p>
    ) : null;

  return (
    <div className={styles.page}>
      <div className={styles.card}>
        <div className={styles.langSwitch} role="group" aria-label={t.langLabel}>
          {LANGS.map(l => (
            <button
              key={l}
              type="button"
              className={styles.langBtn}
              aria-pressed={lang === l}
              onClick={() => switchLang(l)}
            >
              {l.toUpperCase()}
            </button>
          ))}
        </div>
        <p className={styles.eyebrow}>{t.eyebrow}</p>
        <h1 className={styles.title}>{t.title}</h1>
        <p className={styles.intro}>{t.intro}</p>

        <form className={styles.form} onSubmit={onSubmit} noValidate>
          <div className={styles.field}>
            <label className={styles.label} htmlFor="eg-listing">{t.listingLabel}</label>
            <input
              id="eg-listing"
              name="listing"
              className={styles.input}
              type="text"
              inputMode="url"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={t.listingPlaceholder}
              value={listing}
              onChange={e => setListing(e.target.value)}
              {...err('listing')}
            />
            {hint && !errors.listing && <p className={styles.hint} aria-live="polite">{hint}</p>}
            {fieldError('listing')}
          </div>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="eg-phone">{t.phoneLabel}</label>
            <div className={styles.phoneRow}>
              <select
                id="eg-country"
                name="countryCode"
                className={styles.select}
                aria-label={t.countryLabel}
                value={countryCode}
                onChange={e => setCountryCode(e.target.value)}
              >
                {COUNTRY_CODES.map(c => (
                  <option key={c.code} value={c.code}>{lang === 'es' ? (c.labelEs ?? c.label) : c.label}</option>
                ))}
              </select>
              <input
                id="eg-phone"
                name="phone"
                className={styles.input}
                type="tel"
                inputMode="tel"
                autoComplete="tel-national"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                {...err('phone')}
              />
            </div>
            {!errors.phone && <p className={styles.help}>{t.phoneHelp}</p>}
            {fieldError('phone')}
          </div>

          <fieldset className={styles.prefGroup}>
            <legend className={styles.label}>
              {t.preferenceLabel}<span className={styles.optional}>{t.optional}</span>
            </legend>
            <div className={styles.chips}>
              {CONTACT_PREFERENCES.map(p => (
                <label key={p} className={styles.chip} htmlFor={`eg-pref-${p}`}>
                  <input
                    id={`eg-pref-${p}`}
                    type="radio"
                    name="contactPreference"
                    value={p}
                    checked={contactPreference === p}
                    onChange={() => setContactPreference(p)}
                    onClick={() => contactPreference === p && setContactPreference(null)}
                  />
                  <span>{t.preferenceOptions[p]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className={styles.field}>
            <label className={styles.label} htmlFor="eg-name">
              {t.nameLabel}{refId && <span className={styles.optional}>{t.optional}</span>}
            </label>
            <input
              id="eg-name"
              name="name"
              className={styles.input}
              type="text"
              autoComplete="name"
              maxLength={80}
              aria-required={!refId || undefined}
              value={name}
              onChange={e => setName(e.target.value)}
              {...err('name')}
            />
            {fieldError('name')}
          </div>

          {!refId && (
            <div className={styles.field}>
              <label className={styles.label} htmlFor="eg-address">{t.addressLabel}</label>
              <input
                id="eg-address"
                name="address"
                className={styles.input}
                type="text"
                autoComplete="street-address"
                maxLength={200}
                placeholder={t.addressPlaceholder}
                value={address}
                onChange={e => setAddress(e.target.value)}
                {...err('address')}
              />
              {fieldError('address')}
            </div>
          )}

          <div className={styles.field}>
            <label className={styles.consent}>
              <input
                id="eg-consent"
                name="consent"
                className={styles.check}
                type="checkbox"
                checked={consent}
                onChange={e => setConsent(e.target.checked)}
                {...err('consent')}
              />
              <span>{t.consent}</span>
            </label>
            {fieldError('consent')}
          </div>

          <div className={styles.hp} aria-hidden="true">
            <label>
              Company
              <input
                type="text"
                name="company"
                tabIndex={-1}
                autoComplete="off"
                value={company}
                onChange={e => setCompany(e.target.value)}
              />
            </label>
          </div>

          {failed && (
            <p className={styles.formError} role="alert">
              {t.submitError}{' '}
              <a href={SITE.whatsapp} target="_blank" rel="noopener noreferrer">{t.whatsappFallback}</a>
            </p>
          )}

          <button type="submit" className={styles.submit} disabled={sending}>
            {sending ? t.sending : t.submit}
          </button>
        </form>
      </div>
    </div>
  );
}
