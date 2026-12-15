import type { NextAuthConfig } from 'next-auth';

const SCOPE_FIELDS = [
  'activeWorkspaceId',
  'activeWorkspaceName',
  'activeWorkspaceKind',
  'activeStoreId',
  'activeStoreName',
] as const;

// Edge-safe auth config — no Node.js imports (no pg, bcrypt, prisma)
export const authConfig = {
  session: { strategy: 'jwt' },
  providers: [],
  callbacks: {
    jwt({ token, user }) {
      if (user) {
        token.userId = user.id;
        token.locale = user.locale ?? null;
        for (const key of SCOPE_FIELDS) (token as Record<string, unknown>)[key] = user[key] ?? null;
      }
      return token;
    },
    session({ session, token }) {
      session.user.id = token.userId as string;
      session.user.locale = (token.locale as string | null) ?? null;
      for (const key of SCOPE_FIELDS) (session.user as unknown as Record<string, unknown>)[key] = token[key] ?? null;
      return session;
    },
  },
  pages: { signIn: '/sign-in' },
} satisfies NextAuthConfig;
