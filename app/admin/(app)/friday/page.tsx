import { redirect } from 'next/navigation';

// Friday Files now live in each property's page (Friday File tab); the Today routines link there.
export default function Friday() {
  redirect('/admin');
}
