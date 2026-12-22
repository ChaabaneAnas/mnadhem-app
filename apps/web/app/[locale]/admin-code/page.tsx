import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';
import { prisma } from '@mnadhem/database';
import { auth } from '@/auth';
import { redirect } from '@/i18n/navigation';
import { BrandHeading } from '@/components/logo';
import { signOutAction } from '../(dashboard)/account-actions';
import { CodeForm } from './code-form';

export async function generateMetadata() {
  const t = await getTranslations('admin.code');
  return { title: t('title') };
}

/** The second step of an admin's sign-in. Outside /admin, whose layout sends people here. */
export default async function AdminCodePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const session = await auth();
  if (!session) redirect({ href: '/sign-in', locale });
  const user = await prisma.user.findUnique({
    where: { id: session!.user.id },
    select: { isPlatformAdmin: true },
  });
  // Same as the console: anyone else gets a 404.
  if (!user?.isPlatformAdmin) notFound();

  const t = await getTranslations('admin');
  const tn = await getTranslations('nav');

  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="w-full max-w-sm">
        <BrandHeading subtitle={t('nav.subtitle')} />
        <div className="rounded-lg border border-border bg-card p-8">
          <h2 className="text-base font-medium text-foreground">{t('code.title')}</h2>
          <p className="mt-1 mb-6 text-sm text-pretty text-muted-foreground">{t('code.hint')}</p>
          <CodeForm />
        </div>
        <form action={signOutAction} className="mt-4 text-center text-xs text-muted-foreground">
          <button
            type="submit"
            className="rounded-sm font-medium text-foreground underline decoration-input underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {tn('signOut')}
          </button>
        </form>
      </div>
    </main>
  );
}
