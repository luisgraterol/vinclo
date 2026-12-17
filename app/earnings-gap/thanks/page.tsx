import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import Nav from '@/components/Nav';
import Footer from '@/components/Footer';
import { SITE } from '@/lib/content/site';
import { pickLang, STRINGS } from '@/lib/earningsGap';
import styles from '../EarningsGap.module.css';

export const metadata: Metadata = {
  title: 'Earnings Gap Analysis',
  robots: { index: false, follow: false },
};

type Params = Promise<Record<string, string | string[] | undefined>>;

export default async function ThanksPage({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const h = await headers();
  const langParam = Array.isArray(params.lang) ? params.lang[0] : params.lang;
  const lang = pickLang(langParam, h.get('accept-language'));
  const t = STRINGS[lang];
  const bookingUrl = process.env.NEXT_PUBLIC_EARNINGS_GAP_BOOKING_URL;

  return (
    <>
      <Nav />
      <main className={styles.page}>
        <div className={styles.card}>
          <p className={styles.eyebrow}>{t.eyebrow}</p>
          <h1 className={styles.title}>{t.thanksTitle}</h1>
          <p className={styles.intro}>{t.thanksBody}</p>
          <div className={styles.actions}>
            {bookingUrl ? (
              <a className={styles.submit} href={bookingUrl} target="_blank" rel="noopener noreferrer">
                {t.thanksBook}
              </a>
            ) : (
              <a className={styles.submit} href={SITE.whatsapp} target="_blank" rel="noopener noreferrer">
                {t.thanksWhatsapp}
              </a>
            )}
            <Link className={styles.textLink} href="/">{t.thanksBack}</Link>
          </div>
        </div>
      </main>
      <Footer />
    </>
  );
}
