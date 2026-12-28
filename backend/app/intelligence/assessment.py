"""Turn validated judgments into safe localized feedback before evidence and scheduling."""
from ..schemas.assessment import IDEA_ORDER, Assessment, ChapterAnswer, ChapterReply, IdeaMessage, ModelReply
from .feedback_words import WORDS
from .generation import FALLBACK_HI, tokens

_HI = {
    "covered": "आपने यह बात सही बताई।",
    "missing": "यह बात आपके जवाब में नहीं है।",
    "contradicted": "यह बात आपके पेज से मेल नहीं खाती।",
    "uncertain": "यह बात साफ़ नहीं है।",
}
_HINTS_HI = {
    "storage": "बीज रखे रहने के दौरान उनमें क्या बदलाव आ सकता है?",
    "germination": "कर्मचारियों को कैसे पता चलता है कि रखे हुए बीज अभी भी काम के हैं?",
}
_CLARIFY = {
    "en": "Can you explain the unclear part in different words?",
    **{tag: words["clarify"] for tag, words in WORDS.items()},
    "hi": "क्या आप इस हिस्से को दूसरे शब्दों में समझा सकते हैं?",
}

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


def assess(reply: ModelReply, language: str = "en") -> Assessment:
    statuses = {item.idea_id: item.status for item in reply.ideas}
    ideas = tuple(
        IdeaMessage(idea_id=key, status=statuses[key],
                    message=WORDS.get(language, _HI if language == "hi" else _MESSAGES[key])[statuses[key]])
        for key in IDEA_ORDER
    )
    if "uncertain" in statuses.values():
        result = "uncertain"
        hint = _CLARIFY[language]
    elif all(status == "covered" for status in statuses.values()):
        result = "complete"
        hint = None
    else:
        result = "partial"
        hints = WORDS.get(language, _HINTS_HI if language == "hi" else _HINTS)
        hint = next(hints[key] for key in IDEA_ORDER if statuses[key] != "covered")
    return Assessment(
        language=language, result=result, ideas=ideas, hint=hint, retry_allowed=result != "complete"
    )


def assess_chapter(submission: ChapterAnswer, reply: ChapterReply) -> Assessment:
    """Only statuses come from the model. Render verified local messages in page order."""
    statuses = {item.idea_id: item.status for item in reply.ideas}
    if len(statuses) != 2 or set(statuses) != {i.idea_id for i in submission.ideas}:
        raise ValueError("Unexpected judgments")
    language = submission.feedback_language
    messages = []
    hint = None
    for idea in submission.ideas:
        status = statuses[idea.idea_id]
        message = WORDS.get(language, _HI)[status] if language != "en" else {
            "covered": f"You explained {idea.label}.",
            "missing": "This idea is missing.",
            "contradicted": "This part doesn't match your page.",
            "uncertain": "This idea is unclear.",
        }[status]
        messages.append(IdeaMessage(idea_id=idea.idea_id, status=status, message=message))
        if status != "covered" and hint is None:
            if language in WORDS:
                hint = WORDS[language]["fallback"]
            else:
                hint = (idea.hint_hi or FALLBACK_HI) if language == "hi" else idea.hint
    result = "partial" if hint else "complete"
    if "uncertain" in statuses.values():
        result = "uncertain"
        hint = _CLARIFY[language]
    return Assessment(language=language, result=result, ideas=tuple(messages), hint=hint, retry_allowed=bool(hint))


async def practice_check(submission: ChapterAnswer, seconds: float) -> ChapterReply:
    """Practice only. Word overlap cannot establish semantic correctness."""
    words = set(tokens(submission.answer))
    ideas = []
    for idea in submission.ideas:
        # The original evidence may include a numbered heading before the fact.
        fact = set(tokens(idea.criterion))
        covered = len(words & fact) >= max(2, (len(fact) + 1) // 2)
        ideas.append(dict(idea_id=idea.idea_id, status="covered" if covered else "missing"))
    return ChapterReply(ideas=ideas)
