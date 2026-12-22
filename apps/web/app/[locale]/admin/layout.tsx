import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { auth } from '@/auth';
import { redirect } from '@/i18n/navigation';
import { adminRequest } from '@/lib/api';
import { AdminNav } from './_components/admin-nav';

export async function generateMetadata() {
  const t = await getTranslations('admin');
  return { title: { template: `%s · ${t('title')} · Mnadhem`, default: t('title') } };
}

/**
 * The console for the people running Mnadhem. The API decides who is an
 * admin; anyone else gets a 404, so the space does not announce itself. An
 * admin who has not entered a code yet is sent to /admin-code by adminRequest.
 */
export default async function AdminLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  const session = await auth();
  if (!session) redirect({ href: '/sign-in', locale });

  let pending: number;
  try {
    ({ pending } = await adminRequest<{ pending: number }>('/admin/me'));
  } catch (err) {
    // codedError puts the API's code in `digest`.
    if ((err as { digest?: string }).digest === 'INSUFFICIENT_PERMISSIONS') notFound();
    throw err;
  }

  return (
    <div className="flex min-h-svh flex-wrap content-start bg-background">
      <AdminNav pending={pending} name={session!.user.name ?? null} email={session!.user.email ?? ''} />
      <main className="min-w-0 flex-[999_1_560px]">{children}</main>
    </div>
  );
}
