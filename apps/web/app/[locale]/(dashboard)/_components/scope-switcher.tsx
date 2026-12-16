'use client';

import { useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Check, ChevronsUpDown, Layers, Settings } from 'lucide-react';
import { Link, useRouter } from '@/i18n/navigation';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import type { ReachableWorkspace } from '@/lib/scopes';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { switchScope } from '../scope-actions';

/** Up to two letters from the first two words; Array.from keeps Arabic and accented letters whole. */
function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => Array.from(w)[0] ?? '')
    .join('')
    .toUpperCase();
}

/** Store initials, or a stack for "All stores". */
function ScopeMark({ name, all, size = 'lg' }: { name: string; all?: boolean; size?: 'lg' | 'sm' }) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid shrink-0 place-items-center font-semibold',
        size === 'lg'
          ? 'size-9 rounded-md bg-sidebar-accent text-xs text-sidebar-accent-foreground'
          : 'size-6 rounded-sm bg-secondary text-[10px] text-foreground',
      )}
    >
      {all ? <Layers size={size === 'lg' ? 16 : 13} /> : initials(name)}
    </span>
  );
}

interface Props {
  workspaces: ReachableWorkspace[];
  workspaceId: string;
  /** Null: all the workspace's stores. */
  storeId: string | null;
  /** Store name, or "All stores" for an office's whole workspace. */
  title: string;
  /** Office name and store count; absent for a merchant. */
  subtitle?: string;
  /** False for a single-store merchant: same header, nothing to switch to. */
  interactive: boolean;
}

/** Top of the sidebar: the store being worked in, and the switcher when there is more than one (spec 7.2). */
export function ScopeSwitcher({ workspaces, workspaceId, storeId, title, subtitle, interactive }: Props) {
  const t = useTranslations('nav');
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const all = storeId === null && subtitle !== undefined;

  const body = (
    <>
      <ScopeMark name={title} all={all} />
      <span className="min-w-0 flex-1 text-start">
        <span className="block truncate text-[15px] leading-tight font-semibold text-sidebar-foreground" title={title}>
          {title}
        </span>
        {subtitle && (
          <span className="mt-0.5 block truncate text-xs text-sidebar-foreground/60" title={subtitle}>
            {subtitle}
          </span>
        )}
      </span>
    </>
  );

  const frame = 'flex w-full items-center gap-3 px-4 py-4 min-h-[72px]';

  if (!interactive) return <div className={frame}>{body}</div>;

  function choose(ws: string, store: string | null) {
    if (ws === workspaceId && store === storeId) return;
    startTransition(async () => {
      try {
        await switchScope(ws, store);
        router.refresh();
      } catch (err) {
        toast({ variant: 'destructive', title: errorMessage(err) });
      }
    });
  }

  const item = (ws: string, store: string | null, text: string, allStores = false) => {
    const current = ws === workspaceId && store === storeId;
    return (
      <DropdownMenuItem
        key={`${ws}:${store ?? 'all'}`}
        onSelect={() => choose(ws, store)}
        aria-current={current ? 'true' : undefined}
        className="gap-2.5"
      >
        <ScopeMark name={text} all={allStores} size="sm" />
        <span className="flex-1 truncate">{text}</span>
        {current && <Check size={14} className="text-primary" />}
      </DropdownMenuItem>
    );
  };

  const managesStores = workspaces.some((ws) => ws.id === workspaceId && ws.kind === 'FULFILLMENT');

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={pending}
        aria-label={`${t('switchScope')}: ${title}`}
        className={cn(
          frame,
          'outline-none transition-colors hover:bg-sidebar-accent/60 focus-visible:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sidebar-ring data-[state=open]:bg-sidebar-accent/60 disabled:opacity-60',
        )}
      >
        {body}
        <ChevronsUpDown size={15} className="shrink-0 text-sidebar-foreground/60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        alignOffset={8}
        sideOffset={4}
        className="w-[calc(var(--radix-dropdown-menu-trigger-width)-1rem)] min-w-56"
      >
        {workspaces.map((ws, i) => (
          <div key={ws.id}>
            {i > 0 && <DropdownMenuSeparator />}
            {ws.kind === 'MERCHANT' ? (
              item(ws.id, ws.stores[0]?.id ?? null, ws.name)
            ) : (
              <>
                <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">{ws.name}</DropdownMenuLabel>
                {item(ws.id, null, t('allStores'), true)}
                {ws.stores.map((s) => item(ws.id, s.id, s.name))}
              </>
            )}
          </div>
        ))}
        {managesStores && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild className="gap-2.5 text-muted-foreground">
              <Link href="/settings">
                <Settings size={14} className="mx-[5px]" />
                {t('manageStores')}
              </Link>
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
