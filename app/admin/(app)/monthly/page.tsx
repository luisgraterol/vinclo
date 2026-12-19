import { redirect } from 'next/navigation';

// Monthly reports now live in each property's page (Monthly report tab); the Today routines link there.
export default function Monthly() {
  redirect('/admin');
}
