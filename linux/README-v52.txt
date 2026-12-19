MULTIVERSE RP LINUX COMPLETE v52

Linux story writes now require the exact ETag from /load in If-Match.
Use If-None-Match: * when /load confirms there is no saved snapshot.
Update older or custom writers before upgrading this server. Missing or
invalid preconditions return HTTP 428. Conflicting revisions return HTTP 412.
The server refuses these writes. The v51/v52 browser keeps its
local copy if saving to IndexedDB recovery succeeds.

Follow INSTALL-OFFLINE-MODEL-FIRST.txt and multiverse-rp/README.md for setup.
Set the Gallery URL and key for your Linux deployment in the web interface.
The provider catalogue and offline semantic recall model are included.

Story sync uses server events after a confirmed save. Temporary save failures
retry against the known server revision, and a conflicting recovery copy can
be kept when loading the server copy. Theme and wallpaper reload, chat scroll,
and Author's Note saves include the latest fixes.

NanoGPT paid cache-capable routing is an optional per-model Sampling setting.
It starts off for new profiles. An interrupted reply preserves received text
and can be continued. If no reply text arrives, Retry reply sends the existing
turn again without adding another user message.
