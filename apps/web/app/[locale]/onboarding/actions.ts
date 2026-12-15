'use server';

import { getLocale } from 'next-intl/server';
import { StoreType, createFulfillmentWorkspace, createMerchantWorkspace, prisma, slugTaken } from '@mnadhem/database';
import { auth } from '@/auth';
import { redirect } from '@/i18n/navigation';

async function resolveSession() {
  const sess = await auth();
  if (!sess?.user?.id) {
    const locale = await getLocale();
    redirect({ href: '/sign-in', locale });
  }
  return sess!.user.id;
}

function parseStoreFields(formData: FormData) {
  const name = (formData.get('storeName') as string)?.trim();
  const slug = (formData.get('storeSlug') as string)
    ?.toLowerCase()
    .trim()
    .replace(/[^a-z0-9-]/g, '-');
  return { name, slug };
}

export type OnboardingTrack = 'MANUAL' | 'STOREFRONT' | 'OFFICE';

/** Error redirect that keeps the user on the setup form (track) with their input intact. */
function errorUrl(error: string, track: OnboardingTrack, name?: string, slug?: string) {
  const params = new URLSearchParams({ error, track });
  if (name) params.set('storeName', name);
  if (slug) params.set('storeSlug', slug);
  return `/onboarding?${params.toString()}`;
}

async function createStore(
  userId: string,
  name: string,
  slug: string,
  storeType: StoreType,
  track: OnboardingTrack,
) {
  if (await slugTaken(prisma, slug)) {
    const locale = await getLocale();
    redirect({ href: errorUrl('slug_taken', track, name, slug), locale });
  }

  await createMerchantWorkspace(prisma, { userId, name, slug, storeType });
}

export async function createManualStore(formData: FormData) {
  const userId = await resolveSession();
  const locale = await getLocale();
  const { name, slug } = parseStoreFields(formData);
  if (!name || !slug) redirect({ href: errorUrl('missing_fields', 'MANUAL', name, slug), locale });
  await createStore(userId, name, slug, StoreType.MANUAL, 'MANUAL');
  redirect({ href: '/inventory', locale });
}

export async function createStorefrontStore(formData: FormData) {
  const userId = await resolveSession();
  const locale = await getLocale();
  const { name, slug } = parseStoreFields(formData);
  if (!name || !slug) redirect({ href: errorUrl('missing_fields', 'STOREFRONT', name, slug), locale });
  const storeType =
    formData.get('platform') === 'WOOCOMMERCE' ? StoreType.WOOCOMMERCE : StoreType.SHOPIFY;
  await createStore(userId, name, slug, storeType, 'STOREFRONT');
  redirect({ href: '/inventory', locale });
}

/** A fulfillment office: no store yet; its clients' stores are added in Settings. */
export async function createOffice(formData: FormData) {
  const userId = await resolveSession();
  const locale = await getLocale();
  const { name, slug } = parseStoreFields(formData);
  if (!name || !slug) redirect({ href: errorUrl('missing_fields', 'OFFICE', name, slug), locale });
  if (await slugTaken(prisma, slug)) redirect({ href: errorUrl('slug_taken', 'OFFICE', name, slug), locale });
  await createFulfillmentWorkspace(prisma, { userId, name, slug });
  redirect({ href: '/settings/stores', locale });
}
