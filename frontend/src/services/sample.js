const edits = [
  {
    original_text: 'Responsible for leading daily standups and mentoring 4 junior engineers on distributed systems best practices.',
    suggested_text: 'Led daily standups and mentored 4 junior engineers on distributed systems best practices.',
    reason: 'Start with the action and keep the team size visible.',
    title: 'Lead with what you did', category: 'Clarity', severity: 'medium',
  },
  {
    original_text: 'Helped with database query optimization, improving PostgreSQL throughput by 30%.',
    suggested_text: 'Contributed to PostgreSQL query tuning that increased throughput by 30%.',
    reason: 'Connect the database change to the result without claiming sole ownership.',
    title: 'Make the technical contribution clear', category: 'Impact', severity: 'high',
  },
  {
    original_text: 'Assisted with writing unit and integration tests, increasing code coverage to 88%.',
    suggested_text: 'Co-wrote unit and integration tests that raised code coverage to 88%.',
    reason: 'Keep the outcome and use a precise verb for shared work.',
    title: 'Show ownership of testing', category: 'Ownership', severity: 'low',
  },
];

const prompts = {
  staff: 'How did you isolate the slow queries and verify the throughput gain?',
  manager: 'How did you decide which database work to prioritize alongside mentoring?',
  recruiter: 'How would you explain the benefit of the database changes to a customer?',
};

export function sampleResult(mode, persona) {
  if (mode === 'roast') return {
    items: edits.map(e => ({
      category: e.category, severity: e.severity, title: e.title,
      resume_quote: e.original_text, critique: e.reason,
      why_it_hurts: 'A reader scanning the first few words can miss your contribution.',
      suggested_fix: e.suggested_text,
    })),
  };
  if (mode === 'improve') return {
    suggestions: edits.map(e => ({...e, section: 'Experience', type: 'clarity'})),
  };
  return {questions: [
    {competency: 'Communication', question: prompts[persona], evidence: edits[1].original_text},
    {competency: 'Leadership', question: 'Tell me about a time one of your mentees needed a different approach.', evidence: edits[0].original_text},
    {competency: 'Quality', question: 'Which failure did the new tests catch, and how did you measure their impact?', evidence: edits[2].original_text},
  ]};
}

export function sampleFeedback(answer) {
  const personal = /\bI\b/i.test(answer);
  const metric = /\d/.test(answer);
  return {
    strengths: [personal ? 'You spoke in the first person.' : 'You have a starting point to refine.'],
    gaps: [!personal ? 'Describe one action you took yourself.' : !metric ? 'Include a measured result if you have one.' : 'Explain how you verified the result.'],
    follow_up_question: 'What would you do differently next time?',
  };
}
