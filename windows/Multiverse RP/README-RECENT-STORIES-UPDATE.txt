MULTIVERSE RP — RECENT STORIES UPDATE
28 November 2026

Choose your character shows the most recently used character first, based on
activity across all their stories. Opening a story or starting one moves its
character up, and sending, continuing or regenerating a reply records activity.
A reply that finishes in the background uses its original request time.
Characters without a usable activity date are ordered alphabetically.

The Stories sidebar, story switcher, character-specific story list and Chat
History use the same most-recent-first ordering. The character gallery and
Chat History open at the top. The app sorts display copies and saves activity
metadata alongside each story using its existing save path.

Browsers and the Android companion connected to the same Linux server use the
same saved timestamps after loading that server. Windows Portable uses its own
local story folder and keeps its own order within that installation.

Tested both builds in local Chrome at 1280px and 320px. Tests covered opening
old and new stories, delayed replies, most-recent-first order, legacy dates,
reload, story list agreement and the original saved array order. The existing
Linux and Windows backends also passed disposable metadata save/reload checks.

WINDOWS PORTABLE
Replace Multiverse RP/app/index.html and Multiverse RP/app/static/app.js in
the matching locations under the installed Portable folder, then refresh.
The page requests app.js?v=16. Preserve your existing Data, runtime and
vector-runtime folders. The Portable backend still runs on localhost 5003.
