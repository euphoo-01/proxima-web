import type { Metadata } from 'next';
import '@fontsource-variable/golos-text';
import '@fontsource-variable/jetbrains-mono';
import './globals.css';

export const metadata: Metadata = {
  title: {
    default: 'PROXIMA — Учёт и аналитика финансовых активов',
    template: '%s | PROXIMA',
  },
  description:
    'Мультивалютный учёт инвестиций, FIFO, налоги РБ и продвинутая аналитика на базе Oracle Database 26ai.',
};

// синхронно выставляем сохранённую тему до гидратации, чтобы не мигало белым при загрузке
const THEME_BOOTSTRAP_SCRIPT = `
(function(){
  try {
    var saved = localStorage.getItem('proxima-theme');
    var theme = (saved === 'light' || saved === 'dark') ? saved : 'dark';
    document.documentElement.setAttribute('data-theme', theme);
  } catch (e) {}
})();
`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" data-theme="dark" suppressHydrationWarning>
      <body className="min-h-screen bg-[var(--bg)] text-[var(--ink)] antialiased">
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SCRIPT }} />
        {children}
      </body>
    </html>
  );
}
