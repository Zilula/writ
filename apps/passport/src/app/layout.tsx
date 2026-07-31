import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Onbehalf — KYA',
  description: 'Know Your Agent. Let verified agents transact.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <header className="topbar">
          <a className="brand" href="/">
            <span className="mark">◇</span> Onbehalf
            <span className="tag">KYA</span>
          </a>
          <nav>
            <a href="/principal">Principal</a>
            <a href="/platform">Platform</a>
            <a href="/onboarding">Onboarding</a>
          </nav>
        </header>
        <main className="wrap">{children}</main>
        <footer className="foot">
          Records, not rails. Neutral attestation layer · fails closed · selective disclosure.
        </footer>
      </body>
    </html>
  );
}
