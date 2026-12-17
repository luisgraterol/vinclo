import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Nav from '@/components/Nav';
import Footer from '@/components/Footer';
import { pickLang, sanitizeRef } from '@/lib/earningsGap';
import EarningsGapForm from './EarningsGapForm';

export const metadata: Metadata = {
  title: 'Earnings Gap Analysis',
  robots: { index: false, follow: false },
};

type Params = Promise<Record<string, string | string[] | undefined>>;
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function EarningsGapPage({ searchParams }: { searchParams: Params }) {
  const params = await searchParams;
  const h = await headers();
  const lang = pickLang(first(params.lang), h.get('accept-language'));
  const refParam = first(params.ref);
  const ref = refParam ? sanitizeRef(refParam) : null;

  return (
    <>
      <Nav />
      <main>
        <EarningsGapForm initialLang={lang} refId={ref} />
      </main>
      <Footer />
    </>
  );
}
