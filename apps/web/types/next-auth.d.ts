import type { DefaultSession } from 'next-auth';
import type { WorkspaceKind } from '@mnadhem/database';

/** Where the session points; see lib/scopes.ts. Store null = all the workspace's stores. */
interface ScopeFields {
  activeWorkspaceId: string | null;
  activeWorkspaceName: string | null;
  activeWorkspaceKind: WorkspaceKind | null;
  activeStoreId: string | null;
  activeStoreName: string | null;
}

declare module 'next-auth' {
  interface Session {
    user: DefaultSession['user'] & ScopeFields & { id: string; locale: string | null };
  }

  interface User extends Partial<ScopeFields> {
    locale?: string | null;
  }
}

declare module 'next-auth/jwt' {
  interface JWT extends Partial<ScopeFields> {
    userId?: string;
    locale?: string | null;
    /** Pre-workspace sessions; replaced on their next read. */
    activeTenantId?: string | null;
  }
}
