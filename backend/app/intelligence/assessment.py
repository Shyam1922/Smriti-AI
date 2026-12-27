"""Turn validated judgments into safe English feedback before evidence and scheduling."""
from ..schemas.assessment import IDEA_ORDER, Assessment, ChapterAnswer, ChapterReply, IdeaMessage, ModelReply

_MESSAGES = {
    "storage": {
        "covered": "You explained how storage slows ageing.",
        "missing": "Explain the purpose of the storage conditions.",
        "contradicted": "Your explanation of storage conflicts with the passage.",
        "uncertain": "Please clarify what the storage conditions do.",
    },
    "germination": {
        "covered": "You explained the sprouting test.",
        "missing": "Explain why staff also test the stored seeds.",
        "contradicted": "Your explanation of testing conflicts with the passage.",
        "uncertain": "Please clarify what staff check.",
    },
}
_HINTS = {
    "storage": "What could change while the seeds are in storage?",
    "germination": "How do staff know the stored seeds are still usable?",
}


def assess(reply: ModelReply) -> Assessment:
    statuses = {item.idea_id: item.status for item in reply.ideas}
    ideas = tuple(
        IdeaMessage(idea_id=key, status=statuses[key], message=_MESSAGES[key][statuses[key]])
        for key in IDEA_ORDER
    )
    if "uncertain" in statuses.values():
        result = "uncertain"
        hint = "Can you explain the unclear part in different words?"
    elif all(status == "covered" for status in statuses.values()):
        result = "complete"
        hint = None
    else:
        result = "partial"
        hint = next(_HINTS[key] for key in IDEA_ORDER if statuses[key] != "covered")
    return Assessment(
        language="en", result=result, ideas=ideas, hint=hint, retry_allowed=result != "complete"
    )


def assess_chapter(submission: ChapterAnswer, reply: ChapterReply) -> Assessment:
    """Only statuses come from the model. Render verified local messages in page order."""
    statuses = {item.idea_id: item.status for item in reply.ideas}
    if len(statuses) != 2 or set(statuses) != {i.idea_id for i in submission.ideas}:
        raise ValueError("Unexpected judgments")
    messages = []
    hint = None
    for idea in submission.ideas:
        status = statuses[idea.idea_id]
        message = {
            "covered": f"You explained {idea.label}.",
            "missing": "This idea is missing.",
            "contradicted": "This part doesn't match your page.",
            "uncertain": "This idea is unclear.",
        }[status]
        messages.append(IdeaMessage(idea_id=idea.idea_id, status=status, message=message))
        if status != "covered" and hint is None:
            hint = idea.hint
    result = "partial" if hint else "complete"
    if "uncertain" in statuses.values():
        result = "uncertain"
        hint = "Can you explain the unclear part in different words?"
    return Assessment(language="en", result=result, ideas=tuple(messages), hint=hint, retry_allowed=bool(hint))


async def practice_check(submission: ChapterAnswer, seconds: float) -> ChapterReply:
    """Practice only. Word overlap cannot establish semantic correctness."""
    from .generation import tokens

    words = set(tokens(submission.answer))
    ideas = []
    for idea in submission.ideas:
        # The original evidence may include a numbered heading before the fact.
        fact = set(tokens(idea.criterion))
        covered = len(words & fact) >= max(2, (len(fact) + 1) // 2)
        ideas.append(dict(idea_id=idea.idea_id, status="covered" if covered else "missing"))
    return ChapterReply(ideas=ideas)
