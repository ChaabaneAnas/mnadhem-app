import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { BrandHeading } from '@/components/logo';
import { SignUpForm } from './sign-up-form';

export async function generateMetadata() {
  const t = await getTranslations('auth.signUp');
  return { title: t('cardTitle') };
}

export default async function SignUpPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ callbackUrl?: string }>;
}) {
  const { locale } = await params;
  const { callbackUrl } = await searchParams;
  const t = await getTranslations('auth.signUp');

  return (
      <main className="min-h-screen bg-background flex items-center justify-center px-4">
          <div className="w-full max-w-sm">
              <BrandHeading subtitle={t('subtitle')} />

              <div className="bg-card border border-border rounded-lg p-8">
                  <h2 className="text-base font-medium text-foreground mb-6">
                      {t('cardTitle')}
                  </h2>

                  <SignUpForm locale={locale} callbackUrl={callbackUrl} />
              </div>

              <p className="mt-4 text-center text-xs text-muted-foreground">
                  {t('haveAccount')}{' '}
                  <Link
                      href={callbackUrl ? { pathname: '/sign-in', query: { callbackUrl } } : '/sign-in'}
                      className="rounded-sm font-medium text-foreground underline decoration-input underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                      {t('signInLink')}
                  </Link>
              </p>
          </div>
      </main>
  );
}
