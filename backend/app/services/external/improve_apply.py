def apply_edits(resume_text, edits):
    """Apply unique disjoint source spans backwards so replacements never cascade."""
    spans = [(resume_text.index(e["original_text"]), e) for e in edits]
    text = resume_text
    for start, edit in sorted(spans, reverse=True):
        end = start + len(edit["original_text"])
        text = text[:start] + edit["suggested_text"] + text[end:]
    return text
