import { getTranslations } from 'next-intl/server';
import { adminRequest } from '@/lib/api';
import type { QueuePayment } from '../_lib';
import { ReviewClient } from './review-client';

export async function generateMetadata() {
  const t = await getTranslations('admin.nav');
  return { title: t('review') };
}

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ id?: string }> }) {
  const { id } = await searchParams;
  const pending = await adminRequest<QueuePayment[]>('/admin/payments?status=PENDING');
  return <ReviewClient pending={pending} initialId={id} />;
}
