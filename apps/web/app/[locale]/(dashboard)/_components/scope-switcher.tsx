'use client';

import { useTransition } from 'react';
import { useTranslations } from 'next-intl';
import { Check, ChevronsUpDown } from 'lucide-react';
import { useRouter } from '@/i18n/navigation';
import { toast } from '@/hooks/use-toast';
import { useErrorMessage } from '@/lib/api-error';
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

interface Props {
  workspaces: ReachableWorkspace[];
  workspaceId: string;
  /** Null: all the workspace's stores. */
  storeId: string | null;
  label: string;
}

/** Workspace and store picker at the top of the sidebar (spec 7.2). */
export function ScopeSwitcher({ workspaces, workspaceId, storeId, label }: Props) {
  const t = useTranslations('nav');
  const errorMessage = useErrorMessage();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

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

  const item = (ws: string, store: string | null, text: string, indent = false) => {
    const current = ws === workspaceId && store === storeId;
    return (
      <DropdownMenuItem
        key={`${ws}:${store ?? 'all'}`}
        onSelect={() => choose(ws, store)}
        className={indent ? 'ps-6' : undefined}
        aria-current={current ? 'true' : undefined}
      >
        <span className="flex-1 truncate">{text}</span>
        {current && <Check size={14} className="text-chart-4" />}
      </DropdownMenuItem>
    );
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={pending}
        aria-label={t('switchScope')}
        className="flex min-h-6 max-w-full items-center gap-1 rounded-sm pointer-coarse:min-h-11 text-xs text-sidebar-foreground/60 hover:text-sidebar-foreground focus-visible:outline-2 focus-visible:outline-chart-4"
      >
        <span className="truncate" title={label}>{label}</span>
        <ChevronsUpDown size={12} className="shrink-0" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="min-w-56">
        {workspaces.map((ws, i) => (
          <div key={ws.id}>
            {i > 0 && <DropdownMenuSeparator />}
            {ws.kind === 'MERCHANT' ? (
              item(ws.id, ws.stores[0]?.id ?? null, ws.name)
            ) : (
              <>
                <DropdownMenuLabel className="text-xs text-muted-foreground">{ws.name}</DropdownMenuLabel>
                {item(ws.id, null, t('allStores'), true)}
                {ws.stores.map((s) => item(ws.id, s.id, s.name, true))}
              </>
            )}
          </div>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
