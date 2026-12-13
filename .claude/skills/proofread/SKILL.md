---
name: proofread
description: Make a technical document about tsac easy to follow for a reader who has not seen the work, without changing its claims. Give it the path of the document.
---

# Proofreading a document

The document goes through three stages, in this order. A later stage only removes or rewords text, so it does
not undo the work of an earlier stage.

1. Structure, with the `clarify-explanation` agent: places where a reader cannot follow the explanation.
2. Redundancy, with the `cut-redundancy` agent: text whose removal changes nothing that the reader learns.
3. AI phrasing, with the `detect-ai-phrasing` agent: phrasings typical of AI-written text.

In each stage:

1. Start the agent with only the path of the document.
2. Fix each place that it reports. Do not change any claim, and leave a place that you cannot fix without
   changing a claim.
3. Start the agent again. Repeat until it reports nothing, or until it has run three times. Then go on to the
   next stage, and leave the places of its last report as they are.
