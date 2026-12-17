import { redirect } from 'next/navigation';

/** The website lives elsewhere: the program itself opens on the sign-in page. */
export default function Home() {
  redirect('/login');
}
