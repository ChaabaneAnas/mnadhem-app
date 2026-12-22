import { auth } from '@/auth';
import { AccountForm } from './account-form';
import { sectionTitle } from '../_components/section-title';

export const generateMetadata = sectionTitle('account');

export default async function AccountPage() {
  const session = await auth();
  return <AccountForm name={session?.user?.name ?? ''} email={session?.user?.email ?? ''} />;
}
