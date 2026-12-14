import { getTranslations } from 'next-intl/server';

// The page is a client component, which cannot export metadata.
export async function generateMetadata() {
  const t = await getTranslations('nav');
  return { title: t('settings') };
}

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
