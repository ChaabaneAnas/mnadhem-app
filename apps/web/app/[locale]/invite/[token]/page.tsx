import { getTranslations } from 'next-intl/server';
import { findInvite, prisma } from '@mnadhem/database';
import { auth } from '@/auth';
import { Link } from '@/i18n/navigation';
import { BrandHeading } from '@/components/logo';
import { Button } from '@/components/ui/button';
import { joinWorkspace } from './actions';

export async function generateMetadata() {
  const t = await getTranslations('invite');
  return { title: t('title') };
}

/** Where an invite link lands: sign in or sign up, then join the workspace. */
export default async function InvitePage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; token: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ locale, token }, { error }, session, t] = await Promise.all([
    params,
    searchParams,
    auth(),
    getTranslations('invite'),
  ]);
  const found = await findInvite(prisma, token);
  const problem = error ?? found.error;
  const back = `/${locale}/invite/${token}`;

  return (
    <main className="min-h-screen bg-background flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <BrandHeading subtitle={t('title')} />

        <div className="bg-card border border-border rounded-lg p-8">
          {problem || !found.invite ? (
            <>
              <h2 className="text-base font-medium text-foreground mb-2">{t('unusableTitle')}</h2>
              <p role="alert" className="text-sm text-muted-foreground">
                {t.has(`errors.${problem}`) ? t(`errors.${problem}`) : t('errors.INVITE_INVALID')}
              </p>
              <Button asChild variant="outline" className="mt-6 w-full">
                {session ? <Link href="/dashboard">{t('openApp')}</Link> : <Link href="/sign-in">{t('signIn')}</Link>}
              </Button>
            </>
          ) : (
            <>
              <h2 className="text-base font-medium text-foreground mb-2">
                {t('join', { workspace: found.invite.workspace.name })}
              </h2>
              <p className="text-sm text-muted-foreground mb-6">{t(`role.${found.invite.role}`)}</p>
              {session?.user?.id ? (
                <form action={joinWorkspace.bind(null, token)}>
                  <p className="text-xs text-muted-foreground mb-4">
                    {t('signedInAs', { email: session.user.email ?? '' })}
                  </p>
                  <Button type="submit" className="w-full">
                    {t('accept')}
                  </Button>
                </form>
              ) : (
                <div className="flex flex-col gap-2">
                  <Button asChild className="w-full">
                    <Link href={{ pathname: '/sign-up', query: { callbackUrl: back } }}>{t('createAccount')}</Link>
                  </Button>
                  <Button asChild variant="outline" className="w-full">
                    <Link href={{ pathname: '/sign-in', query: { callbackUrl: back } }}>{t('signIn')}</Link>
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </main>
  );
}
