"""Turn validated judgments into safe English feedback before evidence and scheduling."""
from ..schemas.assessment import IDEA_ORDER, Assessment, IdeaMessage, ModelReply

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
