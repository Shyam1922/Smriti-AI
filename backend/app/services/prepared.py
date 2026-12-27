"""Reconstruct and verify private question provenance before reuse or grading."""
import json
import secrets

from ..core.errors import ServiceError
from ..intelligence.generation import StoredGeneration, QuestionRejected, QuestionRule, ranges
from ..schemas.assessment import ChapterAnswer, ChapterIdea
from .chapter_state import fingerprint
from .evidence import RequiredIdea, verify
from .reading import find_page


def segments_for(v, page):
    row = v.db.execute("SELECT ends FROM page_segments WHERE book_id=? AND page=?",
                       (page.book_id, page.page)).fetchone()
    if not row:
        raise ServiceError("unavailable")
    ends = json.loads(row[0])
    if not ends or ends[-1] != len(page.text) or any(
        type(b) is not int or b <= a for a, b in zip([0] + ends, ends)
    ):
        raise ServiceError("unavailable")
    return tuple(page.text[a:b] for a, b in zip([0] + ends, ends))


def verified(page, segments, generated, ids, previous=None):
    spans = ranges(segments, generated, previous)
    ideas = [RequiredIdea(key, *span) for key, span in zip(ids, spans, strict=True)]
    if None in verify(page, ideas):
        raise QuestionRejected(QuestionRule.SOURCE)
    if page.language != "und" and generated.language != page.language:
        raise QuestionRejected(QuestionRule.LANGUAGE)
    return [(r.idea_id, i.criterion, r.start, r.end, r.excerpt) for r, i in zip(ideas, generated.ideas)]


def persist(v, page, segments, generation, previous):
    ids = [secrets.token_urlsafe(12) for _ in range(2)]
    rows = verified(page, segments, generation, ids, previous)
    qid = secrets.token_urlsafe(16)
    v.db.execute("INSERT INTO questions(question_id,book_id,page,question,language) VALUES(?,?,?,?,?)",
                 (qid, page.book_id, page.page, generation.question, generation.language))
    v.db.executemany("INSERT INTO required_ideas VALUES(?,?,?,?,?,?)", [(qid, *row) for row in rows])
    details = generation.model_dump_json()
    binding = fingerprint(qid, page.book_id, page.page, segments, details, rows)
    v.db.execute("INSERT INTO generated_questions VALUES(?,?,?)", (qid, details, binding))
    return qid


def snapshot(v, qid, answer):
    row = v.db.execute(
        "SELECT * FROM questions JOIN generated_questions USING(question_id) WHERE question_id=? AND current",
        (qid,),
    ).fetchone()
    if not row:
        raise ServiceError("unavailable")
    page = find_page(v, row["book_id"], row["page"])
    segments = segments_for(v, page)
    rows = [tuple(r) for r in v.db.execute(
        "SELECT idea_id,criterion,start_offset,end_offset,excerpt FROM required_ideas"
        " WHERE question_id=? ORDER BY start_offset", (qid,))]
    try:
        g = StoredGeneration.model_validate_json(row["details"])
        if (row["binding"] != fingerprint(qid, page.book_id, page.page, segments, row["details"], rows)
                or (row["question"], row["language"]) != (g.question, g.language)
                or rows != verified(page, segments, g, [r[0] for r in rows])):
            raise ValueError
    except ValueError:
        raise ServiceError("unavailable") from None
    return ChapterAnswer(answer=answer, question=g.question, ideas=tuple(
        ChapterIdea(idea_id=r[0], criterion=i.criterion, source=r[4], hint=i.hint, hint_hi=i.hint_hi, label=i.label)
        for i, r in zip(g.ideas, rows)
    ))
