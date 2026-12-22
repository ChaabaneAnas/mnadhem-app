import { getTranslations } from 'next-intl/server';
import { SettingsBack, SettingsLinks } from './_components/settings-tabs';
import { settingsAccess } from './_components/settings-access';

export async function generateMetadata() {
  const t = await getTranslations('nav');
  // A plain string here would drop the brand from the pages below.
  return { title: { template: '%s · Mnadhem', default: t('settings') } };
}

/** Desktop: a grouped side menu. Below `lg`: /settings is the list, and each section links back to it. */
export default async function SettingsLayout({ children }: { children: React.ReactNode }) {
  const access = await settingsAccess();
  return (
    <div className="lg:flex lg:min-h-full">
      <SettingsLinks variant="menu" {...access} />
      <div className="min-w-0 flex-1">
        <SettingsBack />
        {children}
      </div>
    </div>
  );
}
