'use client';

import { useState, useTransition } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Copy } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import {
  changeMemberRole,
  createInvite,
  removeMember,
  revokeInvite,
  type StaffRole,
  type TeamView,
} from '../actions';

type Team = TeamView & { me: { userId: string; role: StaffRole | null } };

/** Staff, their roles, and one-time invite links (spec 7.3). The API enforces who may do what. */
export function TeamSection({ team }: { team: Team }) {
  const t = useTranslations('settings.team');
  const tr = useTranslations('invite.role');
  const locale = useLocale();
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [inviteRole, setInviteRole] = useState<StaffRole>('STAFF');
  const [link, setLink] = useState<string | null>(null);

  const isOwner = team.me.role === 'OWNER';
  /** An ADMIN manages STAFF only; nobody manages the OWNER. */
  const canManage = (role: StaffRole) => role !== 'OWNER' && (isOwner || role === 'STAFF');
  const grantable: StaffRole[] = isOwner ? ['STAFF', 'ADMIN'] : ['STAFF'];

  const run = (work: () => Promise<void>, done?: string) =>
    startTransition(async () => {
      try {
        await work();
        if (done) toast({ variant: 'success', title: done });
        router.refresh();
      } catch (err) {
        toast({ variant: 'destructive', title: errorMessage(err) });
      }
    });

  function invite() {
    run(async () => {
      const { token } = await createInvite(inviteRole);
      setLink(`${window.location.origin}/${locale}/invite/${token}`);
    });
  }

  async function copy() {
    if (!link) return;
    await navigator.clipboard.writeText(link);
    toast({ variant: 'success', title: t('copied') });
  }

  return (
    <div className="space-y-6">
      <section className="space-y-4 rounded-lg border border-border bg-card p-6">
        <div>
          <h2 className="text-sm font-semibold text-foreground">{t('inviteTitle')}</h2>
          <p className="mt-1 text-xs text-muted-foreground">{t('inviteHint')}</p>
        </div>
        <div className="flex flex-wrap items-end gap-3">
          <div className="grid w-full grid-cols-1 gap-1.5 sm:w-auto">
            <Label htmlFor="invite-role">{t('role')}</Label>
            <Select value={inviteRole} onValueChange={(v) => setInviteRole(v as StaffRole)}>
              <SelectTrigger id="invite-role" className="w-full max-w-full sm:w-auto">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {grantable.map((r) => (
                  <SelectItem key={r} value={r}>
                    {tr(r)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <Button size="sm" onClick={invite} disabled={pending}>
            {t('createLink')}
          </Button>
        </div>
        {link && (
          <div className="grid gap-1.5">
            <Label htmlFor="invite-link">{t('linkLabel')}</Label>
            <div className="flex gap-2">
              <Input id="invite-link" readOnly value={link} className="font-mono text-xs" onFocus={(e) => e.target.select()} />
              <Button size="sm" variant="outline" onClick={copy} aria-label={t('copy')}>
                <Copy size={14} />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{t('linkOnce')}</p>
          </div>
        )}
      </section>

      <section aria-labelledby="members">
        <h2 id="members" className="mb-2 text-sm font-semibold text-foreground">{t('membersTitle')}</h2>
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {team.members.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-foreground">
                  {m.name ?? m.email}
                  {m.userId === team.me.userId && <span className="ms-2 text-xs text-muted-foreground">{t('you')}</span>}
                </p>
                <p className="truncate text-xs text-muted-foreground">{m.email}</p>
              </div>
              {canManage(m.role) && m.userId !== team.me.userId ? (
                <>
                  <Select
                    value={m.role}
                    onValueChange={(v) => run(() => changeMemberRole(m.id, v as StaffRole), t('roleChanged'))}
                    disabled={pending}
                  >
                    <SelectTrigger className="w-auto max-w-full" aria-label={t('role')}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {grantable.map((r) => (
                        <SelectItem key={r} value={r}>
                          {tr(r)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => removeMember(m.id), t('removed'))}>
                    {t('remove')}
                  </Button>
                </>
              ) : (
                <span className="text-xs text-muted-foreground">{tr(m.role)}</span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {team.invites.length > 0 && (
        <section aria-labelledby="pending">
          <h2 id="pending" className="mb-2 text-sm font-semibold text-foreground">{t('pendingTitle')}</h2>
          <ul className="divide-y divide-border rounded-lg border border-border bg-card">
            {team.invites.map((i) => (
              <li key={i.id} className="flex items-center gap-3 px-4 py-3">
                <p className="flex-1 text-sm text-foreground">
                  {tr(i.role)}
                  <span className="ms-2 text-xs text-muted-foreground">
                    {t('expires', { date: new Date(i.expiresAt).toLocaleDateString(locale) })}
                  </span>
                </p>
                {canManage(i.role) && (
                  <Button size="sm" variant="outline" disabled={pending} onClick={() => run(() => revokeInvite(i.id), t('revoked'))}>
                    {t('revoke')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
