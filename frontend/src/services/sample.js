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
  const checks=[
    [/\b(in \d{4}|at |when|while|during)/i,'You set the scene.','Start with the team or situation.'],
    [/\bI\s+\w+/i,'You describe your own role.','Name one action you personally took.'],
    [/\d+\s?(%|ms|users|hours)/i,'You include a measurable result.','Add a verified result or describe the change.'],
    [/\b(because|chose|instead|trade-?off)\b/i,'You address a decision.','Explain why you chose this approach.'],
  ];
  const strengths=[],gaps=[];
  for(const [test,yes,no] of checks) {
    if(test.test(answer)) strengths.push(yes);
    else gaps.push(no);
  }
  return {
    strengths:strengths.length?strengths:['No clear evidence yet. Try a concrete example.'],
    gaps:gaps.length?gaps:['Explain how you checked that the result lasted.'],
    grounded_evidence:[answer.trim().slice(0,160)],
    stronger_answer:'When [situation], I needed to [goal]. I [specific action] because [reason]. We verified [result] by [method].',
    follow_up_question:strengths.length>2?'How did you verify the outcome?':'What was the first step you took?',
  };
}
