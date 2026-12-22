import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { BrandHeading } from '@/components/logo';
import { Button } from '@/components/ui/button';

export default async function NotFound() {
  const t = await getTranslations('notFound');
  return (
    <main className="min-h-screen bg-background flex items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <BrandHeading subtitle={t('title')} />
        <div className="bg-card border border-border rounded-lg p-8">
          <p className="text-sm text-muted-foreground">{t('body')}</p>
          <Button asChild variant="outline" className="mt-6 w-full">
            <Link href="/">{t('home')}</Link>
          </Button>
        </div>
      </div>
    </main>
  );
}
