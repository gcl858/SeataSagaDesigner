import type { Metadata } from 'next';
import '@fontsource/plus-jakarta-sans/latin-400.css';
import '@fontsource/plus-jakarta-sans/latin-500.css';
import '@fontsource/plus-jakarta-sans/latin-600.css';
import '@fontsource/plus-jakarta-sans/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-600.css';
import './globals.css';

export const metadata: Metadata = {
  title: 'Seata Saga State Machine Designer',
  description:
    'Visual state machine designer, validator, JSON editor, and compensation simulator for Apache Seata Saga distributed transactions.',
  openGraph: {
    title: 'Seata Saga State Machine Designer',
    description:
      'Visual state machine designer, validator, JSON editor, and compensation simulator for Apache Seata Saga distributed transactions.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Seata Saga State Machine Designer',
    description:
      'Visual state machine designer, validator, JSON editor, and compensation simulator for Apache Seata Saga distributed transactions.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="zh-Hant" suppressHydrationWarning>
      <body
        className="font-sans antialiased bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 overflow-x-hidden"
        suppressHydrationWarning
      >
        {children}
      </body>
    </html>
  );
}
