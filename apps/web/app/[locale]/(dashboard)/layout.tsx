import { Suspense } from 'react';
import { getTranslations } from 'next-intl/server';
import { prisma } from '@mnadhem/database';
import { auth } from '@/auth';
import { redirect, Link } from '@/i18n/navigation';
import { isRtl } from '@/i18n/routing';
import { Logo } from '@/components/logo';
import { apiRequest } from '@/lib/api';
import { SidebarNav, type NavCounts } from './_components/sidebar-nav';
import { ScopeSwitcher } from './_components/scope-switcher';
import { UserMenu } from './_components/user-menu';
import { TopBar } from './_components/top-bar';
import { TabBar } from './_components/tab-bar';
import { SubscriptionBanner } from './_components/subscription-banner';
import { reachableWorkspaces } from '@/lib/scopes';
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarHeader,
    SidebarInset,
    SidebarProvider
} from '@/components/ui/sidebar';

export default async function DashboardLayout({
    children,
    params
}: {
    children: React.ReactNode;
    params: Promise<{ locale: string }>;
}) {
    const { locale } = await params;
    const t = await getTranslations('nav');
    const tc = await getTranslations('common');
    const session = await auth();
    if (!session) redirect({ href: '/sign-in', locale });
    // `redirect` above throws, so `session` is non-null past this point.
    const user = session!.user;
    if (!user.activeWorkspaceId)
        redirect({ href: '/onboarding', locale });

    // The sidebar header names the store being worked in; an office adds its
    // own name and store count underneath.
    const office = user.activeWorkspaceKind === 'FULFILLMENT';
    const workspaces = await reachableWorkspaces(user.id);
    const showSwitcher = office || workspaces.length > 1;
    const scopeTitle = office
        ? (user.activeStoreName ?? t('allStores'))
        : (user.activeStoreName ?? user.activeWorkspaceName ?? user.name ?? tc('storeFallback'));
    const storeCount = workspaces.find((ws) => ws.id === user.activeWorkspaceId)?.stores.length ?? 0;
    const scopeSubtitle = office
        ? // Isolated, so a Latin office name keeps its place in the Arabic line.
          `\u2068${user.activeWorkspaceName}\u2069 · ${t('storeCount', { count: storeCount })}`
        : undefined;

    const [member, counts, account] = await Promise.all([
        prisma.workspaceMember.findUnique({
            where: { workspaceId_userId: { workspaceId: user.activeWorkspaceId!, userId: user.id } },
            select: { role: true },
        }),
        // The counts are a hint; a failure must not take the whole app down with it.
        apiRequest<NavCounts>('/stats/nav-counts').catch(() => null),
        prisma.user.findUnique({ where: { id: user.id }, select: { isPlatformAdmin: true } }),
    ]);
    // Platform admins work in the console only, even when they own a store.
    if (account?.isPlatformAdmin) redirect({ href: '/admin', locale });

    return (
        <SidebarProvider>
            <Sidebar side={isRtl(locale) ? 'right' : 'left'}>
                {/* The store being worked in; the switcher when there is more than one */}
                <SidebarHeader className="p-0 gap-0 border-b border-sidebar-border">
                    <ScopeSwitcher
                        workspaces={workspaces}
                        workspaceId={user.activeWorkspaceId!}
                        storeId={user.activeStoreId}
                        title={scopeTitle}
                        subtitle={scopeSubtitle}
                        interactive={showSwitcher}
                    />
                </SidebarHeader>

                {/* Navigation */}
                <SidebarContent className="px-3 py-4">
                    <SidebarNav counts={counts} />
                </SidebarContent>

                {/* You, with language and Sign out in your menu; the product signs off underneath */}
                <SidebarFooter role="contentinfo" className="gap-1 border-t border-sidebar-border px-3 py-3">
                    <UserMenu
                        name={user.name ?? null}
                        email={user.email ?? ''}
                        role={member ? t(`role.${member.role}`) : null}
                    />
                    <Link
                        href="/dashboard"
                        className="flex w-fit items-center gap-1.5 rounded-md px-2 py-1 text-xs text-sidebar-foreground/55 outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
                    >
                        <Logo className="h-3.5 w-3.5 shrink-0 [--logo-accent:var(--chart-4)]" aria-hidden />
                        Mnadhem
                    </Link>
                </SidebarFooter>
            </Sidebar>

            {/* Main content */}
            <SidebarInset>
                <Suspense fallback={<div className="h-12 shrink-0 border-b border-border" />}>
                    <TopBar storeName={scopeTitle} office={office} />
                </Suspense>
                <Suspense>
                    <SubscriptionBanner workspaceId={user.activeWorkspaceId!} />
                </Suspense>
                <div className="flex-1 overflow-auto max-md:pb-16">{children}</div>
                <TabBar />
            </SidebarInset>
        </SidebarProvider>
    );
}
