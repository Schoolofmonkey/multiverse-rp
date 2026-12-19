MULTIVERSE RP — STORY SAVES ON THE UNIFIED BACKEND

Use INSTALL-OFFLINE-MODEL-FIRST.txt from the ZIP root for the complete file
list and installation steps. multiverse-gallery.service on port 5003
owns /load and /save and uses the existing Gallery authentication.

Server stories live in /var/lib/multiverse-rp/rp_cloud_save.json. A successful
write keeps the prior snapshot in rp_cloud_save.previous.json and publishes the
new snapshot atomically. Update the app code without copying over either file.

A fresh server reports that there is no snapshot. When recovery exists in the
browser but the server is missing, empty, unreachable or has newer revisions,
the app protects the local copy. Use the storage notice and the explicit
publish option only after checking the destination and backing up both copies.

Changing the Gallery server opens that server's own story library after
confirmation. To migrate, export from the source, connect to the destination,
then explicitly confirm the import there. An import replaces the destination
story snapshot. Keep an independent copy of its current data before import.
Gallery media and settings are covered by the separate full-backup workflow.
