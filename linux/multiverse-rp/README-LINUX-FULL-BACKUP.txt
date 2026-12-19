MULTIVERSE RP — LINUX FULL BACKUP AND RESTORE
==============================================

Use INSTALL-OFFLINE-MODEL-FIRST.txt at the ZIP root to install or update the
complete unified port-5003 service. The release ZIP contains application code.
The Backup Everything action creates a separate personal backup ZIP.

BACKUP ACCESS
-------------
Full backup, restore staging and restored browser preferences require a
separate administrator key. Provision it from the trusted installation:

    sudo python3 -I /var/www/html/multiverse_full_backup.py provision-key

This creates /var/lib/multiverse-rp/backup_access_key for www-data with
mode 0600. Use --owner only if the Gallery service runs under a different
account. Re-running provisioning keeps the existing key. To retrieve it:

    sudo cat /var/lib/multiverse-rp/backup_access_key

Open Gallery > Settings and enter the key into the backup controls when
prompted. The regular Gallery credential grants normal application access.
Keep the backup key and downloaded ZIP private. Full backups contain stories,
media and server settings, potentially including stored API credentials.

VERIFY AND RESTORE
------------------
Keep a complete trusted release available. With an installed copy:

    bash /var/www/html/restore-multiverse.sh --verify-only /path/to/backup.zip
    sudo bash /var/www/html/restore-multiverse.sh /path/to/backup.zip

On a fresh host, first install Python 3. Run the same commands with the helper
path inside a complete trusted release directory controlled by your account.
Verification reads the ZIP as data, compares its contents with its manifest,
and accepts existing Multiverse RP full backups. The hashes detect corruption.
Use your own trusted backup when applying the saved content and settings.

The restore applies saved characters, stories, memories, settings and media.
It installs the frontend, backend and port-5003 service unit from the trusted
release that runs the restore, so older backups keep their data without reverting
the application code. It creates a safety backup of an existing saved installation,
enables Apache, and checks the unified service before reporting success. If you
restore an older backup without a backup key, an existing key is retained. Run
provision-key on a fresh host whenever the restored backup has no key.

The browser's Prepare Restore action validates and stages a ZIP. Applying the
restore requires the Linux administrator command shown by the app. Apply Browser
Preferences can restore the non-secret preferences packaged from the browser
that created the backup. Browser drafts and IndexedDB on other devices remain
outside the server backup.

The unified backend on port 5003 continues to handle stories, Gallery, backup
and semantic recall. Derived recall indexes and thumbnail caches are excluded.
The bundled private offline-model folder is included when present.
