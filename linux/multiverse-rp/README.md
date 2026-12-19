# Multiverse RP for Linux and DietPi

Apache serves the browser UI. The unified `multiverse-gallery.service` on
port **5003** owns stories, Gallery, settings, full backup, semantic
recall, and optional transport for named cloud model providers. Follow `INSTALL-OFFLINE-MODEL-FIRST.txt` at the ZIP root for a complete
upgrade or clean installation.

- `README-LINUX-STORY-CUTOVER.txt` covers story storage, recovery and moving
  between servers.
- `README-SEMANTIC-RECALL.txt` covers the optional local BGE model.
- `README-LINUX-FULL-BACKUP.txt` covers full backup and trusted restore tools.

Keep the app files and unchanged `static/` layout together. For app changes,
increment the asset query version in `index.html` and hard-refresh the browser.
Keep the model and story data outside the Apache web root. Gallery media live
in `char/` and should be preserved during any update.

Site-specific defaults belong in `static/site-config.js`. Share the clean ZIP with blank values.
