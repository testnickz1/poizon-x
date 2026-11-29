import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import { BRAND, PREFIX, SUPPORT_LINK } from '@/lib/config';
import AuthForm from './AuthForm';
import StickerBackground from '@/components/StickerBackground';

export const dynamic = 'force-dynamic';

export default async function LoginPage({ searchParams }: { searchParams: { ref?: string } }) {
  const u = await getUser();
  if (u) redirect('/home');
  return (
    <>
      <StickerBackground />
      <AuthForm brand={BRAND} prefix={PREFIX} manager={SUPPORT_LINK} initialRef={searchParams.ref ?? ''} />
    </>
  );
}