import "@repo/ui/styles.css";
import "../globals.css";
import type { Metadata } from "next";
import localFont from "next/font/local";
import { GeistSans } from "geist/font/sans";
import { notFound } from "next/navigation";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { setRequestLocale } from "next-intl/server";
import { routing, isRtl } from "@/i18n/routing";
import { DirectionProvider } from "@/components/ui/direction";
import { Toaster } from "@/components/ui/toaster";

// Geist has no Arabic letters. The unicode-range keeps Latin text and digits in
// Geist, and means the file is only downloaded when Arabic is on screen.
const readexArabic = localFont({
  src: "../fonts/ReadexPro-Arabic.woff2",
  variable: "--font-arabic",
  weight: "160 700",
  preload: false,
  adjustFontFallback: false,
  declarations: [
    {
      prop: "unicode-range",
      value: "U+0600-06FF, U+0750-077F, U+08A0-08FF, U+200C-200D, U+FB50-FDFF, U+FE70-FEFC",
    },
  ],
});

export const metadata: Metadata = {
  title: { template: "%s · Mnadhem", default: "Mnadhem — منظّم" },
  description: "COD inventory & courier operations dashboard",
};

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) {
    notFound();
  }

  // Enable static rendering for this locale.
  setRequestLocale(locale);

  return (
    // Browser extensions inject attributes into <html> and <body> before React
    // hydrates — Grammarly (data-gr-ext-installed, data-new-gr-c-s-check-loaded)
    // and Scribe (data-scribe-recorder-ready) among them — and React reports
    // that as a hydration mismatch the app can neither prevent nor repair.
    // The suppression below is one level deep, covering only these two elements'
    // own attributes and text, so genuine mismatches inside the app still warn.
    <html lang={locale} dir={isRtl(locale) ? "rtl" : "ltr"} suppressHydrationWarning>
      <body className={`${GeistSans.variable} ${readexArabic.variable}`} suppressHydrationWarning>
        <NextIntlClientProvider>
          <DirectionProvider dir={isRtl(locale) ? "rtl" : "ltr"}>
            {children}
            {/* Inside the intl provider so toast copy can be translated at the call site. */}
            <Toaster />
          </DirectionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
