# ResumeIQ launch kit

Use the sample-only [12-second walkthrough](resumeiq-demo.mp4) and the [anonymous scorecard](interview-scorecard.png). Check that the deployed build matches the clip before posting.

## X draft

I built a resume checker that shows you the exact lines it flags. Compare a six-second scan with the extracted text, then watch what changes when you edit two bullets. Try the sample without signing in. Which suggestion would you reject?

First reply — Try the review desk at https://resume-iq-sigma-rouge.vercel.app/

## Community post draft

**Would you trust the way a resume parser reads your PDF?**

I built ResumeIQ to compare two views of a resume. One highlights passages for a quick skim. The other shows the extracted text in reading order. You can try the sample or review a text-based PDF in your browser while signed out.

I’m looking for examples of layouts that break the reading order. If you try it, please describe the layout or use a synthetic example. Keep personal resumes out of public replies.

## LinkedIn draft

My favorite part of building ResumeIQ was making the edit review reversible. Accept a change, see how the score shifts, undo it, and compare the actual wording. The score is a writing heuristic. The final judgment belongs to the person who did the work.

The clip uses a sample resume. Try a mock interview and download a scorecard that leaves out your answers. What would you want to know before you accepted a rewrite?

## Release checklist

- Verify the production origin, SMTP delivery and configured Google or GitHub sign-in. Review the terms and privacy text.
- Run the tests in the project README. Link the architecture and test commands from the repository.
- Use community threads where project feedback is allowed. Avoid publishing applicant information. Answer early questions while the launch is active.
- Report only measured usage, such as completed reviews and accepted edits. No usage claims are included here.
