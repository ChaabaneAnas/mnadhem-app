import { getTranslations } from 'next-intl/server';
import { prisma } from '@mnadhem/database';
import { auth } from '@/auth';
import { SettingsTabs } from './_components/settings-tabs';

// The pages are client components, which cannot export metadata.
export async function generateMetadata() {
  const t = await getTranslations('nav');
  return { title: t('settings') };
}

/** Tabs by URL (spec 8): Stores only for an office, Team only for OWNER/ADMIN. */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  const user = session?.user;
  const member = user?.activeWorkspaceId
    ? await prisma.workspaceMember.findUnique({
        where: { workspaceId_userId: { workspaceId: user.activeWorkspaceId, userId: user.id } },
        select: { role: true },
      })
    : null;
  const manager = member?.role === 'OWNER' || member?.role === 'ADMIN';
  const office = user?.activeWorkspaceKind === 'FULFILLMENT';

  return (
    <>
      <SettingsTabs office={office} manager={manager} />
      {children}
    </>
  );
}
