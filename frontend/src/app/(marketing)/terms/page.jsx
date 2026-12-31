import Link from 'next/link';
import {Brand} from '@/components/DeskArt';

export default function Terms(){
  return <div className="desk"><main className="reading">
    <Brand/><h1>Terms of use</h1>
    <p>Use ResumeIQ with documents you have permission to process. Keep your sign-in details private and share review links only with people you trust.</p>
    <p>Review all suggested edits before applying. You are responsible for the accuracy of the information you submit to employers. Scores are estimates and cannot predict an interview or hiring decision.</p>
    <p>Read about storage, sharing, and third-party processing in the <Link href="/privacy">privacy policy</Link>.</p>
  </main></div>;
}
