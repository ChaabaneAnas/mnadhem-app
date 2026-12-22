import { notFound } from 'next/navigation';
import { getTranslations } from 'next-intl/server';

// Here because Next ignores metadata exported from not-found.tsx.
export async function generateMetadata() {
  const t = await getTranslations('notFound');
  return { title: t('title') };
}

/** Any address no other route takes, so it gets the translated not-found page and not Next's own. */
export default function UnknownPage() {
  notFound();
}
