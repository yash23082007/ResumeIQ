import {Brand} from '@/components/DeskArt';
export default function Privacy(){
  return <div className="desk"><main className="reading">
    <Brand/><h1>Privacy and data use</h1>
    <p>Do not upload confidential data. When signed out, a PDF is read in your browser. The local review uses wording checks. Choosing to save sends the extracted text to your account. Other uploads send a file to the ResumeIQ server for text extraction. Your account stores the extracted text, parsed sections, file name and saved revisions.</p>
    <p>This tab keeps your job description, review results and interview drafts in session storage for reloads. Sign out or clear site data to remove them. Removing a private PDF from the desk also clears its local copy.</p>
    <h2>External feedback</h2>
    <p>When you request AI feedback on a saved resume, the server sends resume text to Groq. If Groq is unavailable or rate-limited, the request may fall back to Google Gemini (AI Studio) and then OpenRouter and the free model host it selects. Interview and job tools can also send your job description, question, competency and answer. These services have their own retention policies.</p>
    <p>A personal Groq key stays in page memory until reload or sign-out and is transmitted to the API for status and feedback. It disables fallback. The server can cache provider responses in memory for 15 minutes by default.</p>
    <h2>Sharing and removal</h2>
    <p>Anyone with a valid review link can read the full text of that version. Revoke the link or delete the version to remove access. Optional public profile checks send handles to GitHub, Codeforces and LeetCode.</p>
    <p>Delete individual versions in My resumes. Account deletion removes saved records and development files. Downloads, backups and third-party records may remain.</p>
  </main></div>
}
