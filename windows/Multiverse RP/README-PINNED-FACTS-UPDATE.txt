MULTIVERSE RP — QUIETER MEMORY UPDATE
28 November 2026

Semantic Recall uses the recent scene when you send a brief acknowledgement,
a small gesture such as *nods*, or use Continue. It takes at most one recent
substantive turn from each speaker in the same story, within the last eight
dialogue turns. A specific message still supplies its own search query.
The existing 700-token default and your saved recall preferences continue to
apply. This uses the current local BGE index and its single lookup per turn.

Conversation Memory shows the rolling summary and Pinned facts. Expand
Advanced to use Backfill, Auto-Remember, the output slider, the recall toggle
and budget, Rebuild index, or detailed diagnostic counts. The automatic rolling
summary preference remains in AI / API settings and there is no idle backlog
worker. The story's manual and linked facts are available in Pinned facts.
If a linked source changes, the facts are held out of prompts for review in
that panel. The brain button opens those facts when a link already exists.

Both builds passed disposable desktop and 320px browser checks for the drawer
and pinned facts. Context query fixtures tested specific inputs, acknowledgements,
Continue, regeneration, story switching, failed recall, and no additional model
calls. The bundled BGE model scored the relevant passage 0.424 with *nods* alone
and 0.740 with recent dialogue in one synthetic scene. Checkpoint, save-recovery
and message-linked facts regressions passed. No live deployment was performed.

UPDATING WINDOWS PORTABLE
Replace Multiverse RP/app/index.html and Multiverse RP/app/static/app.js in
the equivalent locations under your installed Portable folder, then refresh.
The page requests app.js?v=15. Preserve your existing Data, runtime and
vector-runtime folders. The existing localhost port 5003 backend handles saves.
