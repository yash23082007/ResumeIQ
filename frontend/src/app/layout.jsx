import '@fontsource/space-grotesk/latin-400.css';
import '@fontsource/space-grotesk/latin-500.css';
import '@fontsource/space-grotesk/latin-600.css';
import '@fontsource/space-grotesk/latin-700.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '@fontsource/ibm-plex-mono/latin-600.css';
import '@fontsource/ibm-plex-mono/latin-700.css';
import './globals.css';
import './desk.css';
import './tailwind.css';
import './neo.css';
import Providers from '@/components/Providers';

export const metadata = {
  title: 'ResumeIQ — Resume review desk',
  description: 'A focused resume review workspace for clearer structure, stronger evidence, and better job alignment.',
  keywords: 'resume review, ATS check, resume feedback, job application',
  authors: [{ name: 'ResumeIQ' }],
};

export const viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#fafaf8',
};

export default function RootLayout({ children }) {
  return (
    <html lang="en" data-scroll-behavior="smooth">
      <body>
        <Providers>
          {children}
        </Providers>
      </body>
    </html>
  );
}
