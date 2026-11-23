import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { BRAND, PREFIX, MANAGER } from '@/lib/config';
import AuthForm from './AuthForm';

export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: { ref?: string } }) {
  const u = await getUser();
  if (u) redirect('/home');
  return <AuthForm brand={BRAND} prefix={PREFIX} manager={MANAGER} initialRef={searchParams.ref ?? ''} />;
}