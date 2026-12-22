import { getTranslations } from 'next-intl/server';

/** A settings page's browser title: the name it has in the settings menu. */
export const sectionTitle = (key: string) => async () => {
  const t = await getTranslations('settings.tabs');
  return { title: t(key) };
};
