import { getTranslations } from 'next-intl/server';
import { getTeam } from '../actions';
import { TeamSection } from '../_components/team-section';
import { sectionTitle } from '../_components/section-title';

export const generateMetadata = sectionTitle('team');

export default async function TeamPage() {
  const [team, t] = await Promise.all([getTeam(), getTranslations('settings.team')]);
  return (
    <div className="max-w-2xl p-4 sm:p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-xl font-semibold text-foreground">{t('title')}</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">{t('subtitle')}</p>
      </div>
      <TeamSection team={team} />
    </div>
  );
}
