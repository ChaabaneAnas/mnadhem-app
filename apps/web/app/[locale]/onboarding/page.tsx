import { getTranslations } from 'next-intl/server';
import { prisma } from '@mnadhem/database';
import { auth } from '@/auth';
import { redirect } from '@/i18n/navigation';
import { signOutAction } from '../(dashboard)/account-actions';
import { OnboardingWizard } from './onboarding-wizard';

export async function generateMetadata() {
  const t = await getTranslations('onboarding');
  return { title: t('createStoreTitle') };
}

export default async function OnboardingPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string; track?: string; storeName?: string; storeSlug?: string }>;
}) {
  const [{ locale }, session, { error, track, storeName, storeSlug }] = await Promise.all([
    params,
    auth(),
    searchParams,
  ]);
  if (!session) redirect({ href: '/sign-in', locale });
  // `redirect` above throws, so `session` is non-null past this point.
  if (session!.user.activeWorkspaceId) redirect({ href: '/inventory', locale });
  // A platform admin has no store to create.
  const account = await prisma.user.findUnique({ where: { id: session!.user.id }, select: { isPlatformAdmin: true } });
  if (account?.isPlatformAdmin) redirect({ href: '/admin', locale });

  const t = await getTranslations('onboarding');
  const tn = await getTranslations('nav');

  return (
    <main className="min-h-screen bg-background flex flex-col items-center justify-center px-4">
      <OnboardingWizard
        initialError={error}
        initialTrack={track === 'MANUAL' || track === 'STOREFRONT' || track === 'OFFICE' ? track : undefined}
        defaultStoreName={storeName}
        defaultStoreSlug={storeSlug}
      />

      {/* The app's own sign-out, not Auth.js's unstyled English confirm page. */}
      <form action={signOutAction} className="mt-8 text-center text-xs text-muted-foreground">
        {t('wrongAccount')}{' '}
        <button
          type="submit"
          className="rounded-sm font-medium text-foreground underline decoration-input underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {tn('signOut')}
        </button>
      </form>
    </main>
  );
}
