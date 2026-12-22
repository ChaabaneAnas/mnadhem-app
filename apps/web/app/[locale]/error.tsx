'use client';

import PageError from './(dashboard)/error';

/** For what fails above a section's own boundary, such as the console's layout when the API is down. */
export default function LocaleError(props: React.ComponentProps<typeof PageError>) {
  return (
    <main className="min-h-svh bg-background">
      <PageError {...props} />
    </main>
  );
}
