from .provider import structured
from .schemas import InterviewQuestionsResponse, InterviewFeedback


PERSONAS = {
    "staff": "a senior staff engineer probing depth of technical ownership and system design judgment",
    "manager": "an engineering manager assessing leadership, collaboration and delivery judgment",
    "recruiter": "a technical recruiter screening for role fit, communication clarity and career narrative",
}


def generate_questions(resume_text, jd_text=None, persona=None):
    inputs = dict(resume=resume_text[:12000], job=(jd_text or "")[:6000])
    lens = PERSONAS.get(persona or "", "")

    def check(data):
        if len({q.question.strip().casefold() for q in data.questions}) != len(data.questions):
            raise ValueError("Duplicate question")
        for q in data.questions:
            if not any(q.evidence in source for source in inputs.values()):
                raise ValueError("Missing evidence")

    task = ("Ask exactly three distinct interview questions about competencies grounded in the resume and "
            "target job if supplied. For each, copy a short exact substring from either as evidence.")
    if lens:
        task += (" Frame every question as if asked by " + lens +
                 ". Keep questions answerable from the candidate's own experience.")
    data, meta = structured(InterviewQuestionsResponse, task, inputs, check)
    return dict(**data, count=len(data["questions"]), persona=persona or "", **meta)


def generate_feedback(answer, question, competency, jd_text=None, resume_text=""):
    def check(data):
        if any(quote not in answer for quote in data.grounded_evidence):
            raise ValueError("Ungrounded answer feedback")

    data, meta = structured(InterviewFeedback,
        "Coach the candidate on their answer and ask one follow-up. Copy verbatim substrings "
        "of the answer only as grounded_evidence. Use separate complete sentences for each "
        "strength and gap. Provide a concise first-person stronger_answer using only facts "
        "from the answer, with bracketed prompts for any missing evidence. Never put a "
        "follow-up question in stronger_answer.",
        dict(answer=answer, question=question, competency=competency,
             job=jd_text or "", resume=resume_text[:12000]), check)
    return {**data, **meta}
