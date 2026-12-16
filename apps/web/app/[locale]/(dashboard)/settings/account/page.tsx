import { auth } from '@/auth';
import { AccountForm } from './account-form';

export default async function AccountPage() {
  const session = await auth();
  return <AccountForm name={session?.user?.name ?? ''} email={session?.user?.email ?? ''} />;
}
