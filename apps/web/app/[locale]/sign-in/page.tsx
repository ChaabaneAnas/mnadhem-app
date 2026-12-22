import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { BrandHeading } from '@/components/logo';
import { SignInForm } from './sign-in-form';

export async function generateMetadata() {
  const t = await getTranslations('auth.signIn');
  return { title: t('cardTitle') };
}

export default async function SignInPage({
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ error?: string; callbackUrl?: string }>;
}) {
  const { error, callbackUrl } = await searchParams;
  const t = await getTranslations('auth.signIn');

  return (
      <main className="min-h-screen bg-background flex items-center justify-center px-4">
          <div className="w-full max-w-sm">
              <BrandHeading subtitle={t('subtitle')} />

              {/* Card */}
              <div className="bg-card border border-border rounded-lg p-8">
                  <h2 className="text-base font-medium text-foreground mb-6">
                      {t('cardTitle')}
                  </h2>

                  <SignInForm callbackUrl={callbackUrl} initialError={error} />
              </div>

              <p className="mt-4 text-center text-xs text-muted-foreground">
                  {t('noAccount')}{' '}
                  <Link
                      href={callbackUrl ? { pathname: '/sign-up', query: { callbackUrl } } : '/sign-up'}
                      className="rounded-sm font-medium text-foreground underline decoration-input underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                      {t('createOne')}
                  </Link>
              </p>
          </div>
      </main>
  );
}
