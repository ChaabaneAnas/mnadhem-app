import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import bcrypt from 'bcryptjs';
import { prisma } from '@mnadhem/database';
import { authConfig } from './auth.config';
import { resolveScope, type SessionScope } from './lib/scopes';

function scopeFields(scope: SessionScope | null) {
  return {
    activeWorkspaceId: scope?.workspaceId ?? null,
    activeWorkspaceName: scope?.workspaceName ?? null,
    activeWorkspaceKind: scope?.workspaceKind ?? null,
    activeStoreId: scope?.storeId ?? null,
    activeStoreName: scope?.storeName ?? null,
  };
}

export const { handlers, auth, signIn, signOut, unstable_update } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        const email = credentials?.email as string | undefined;
        const password = credentials?.password as string | undefined;
        if (!email || !password) return null;

        const user = await prisma.user.findUnique({ where: { email } });
        if (!user?.passwordHash) return null;

        const valid = await bcrypt.compare(password, user.passwordHash);
        if (!valid) return null;

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          locale: user.locale,
          ...scopeFields(await resolveScope(user.id)),
        };
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    async jwt(params) {
      const token = authConfig.callbacks.jwt(params);
      const { trigger, session } = params;
      const userId = token.userId as string | undefined;

      // "Your account" saved a new name.
      const newName = (session as { name?: unknown } | undefined)?.name;
      if (trigger === 'update' && typeof newName === 'string') token.name = newName;

      // The switcher: checked against the database again, never trusted from the client.
      const wanted = (session as { scope?: { workspaceId: string; storeId: string | null } } | undefined)?.scope;
      if (trigger === 'update' && userId && wanted) {
        const scope = await resolveScope(userId, wanted);
        if (scope) Object.assign(token, scopeFields(scope));
        return token;
      }

      // Self-healing: no workspace yet (just onboarded or accepted an invite), a
      // session from before workspaces, or a workspace the user was removed from
      // (then the next one they can reach, or none, which leads to onboarding).
      // shortcut: one lookup per auth() call, since RSC cannot persist the token; throttle if it shows up in profiles.
      if (userId) {
        const workspaceId = token.activeWorkspaceId as string | null | undefined;
        const storeId = (token.activeStoreId as string | null | undefined) ?? null;
        const scope =
          (workspaceId && (await resolveScope(userId, { workspaceId, storeId }))) ||
          // The store was archived: stay in the office, on "All stores".
          (workspaceId && storeId && (await resolveScope(userId, { workspaceId, storeId: null }))) ||
          (await resolveScope(userId));
        Object.assign(token, scopeFields(scope || null));
        delete token.activeTenantId;
      }
      return token;
    },
  },
});
