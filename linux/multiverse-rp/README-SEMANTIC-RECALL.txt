MULTIVERSE RP — OFFLINE BGE SEMANTIC RECALL

Follow INSTALL-OFFLINE-MODEL-FIRST.txt from the ZIP root for the complete
deployment. Place the bundled offline-model/ outside the Apache root at
/var/lib/multiverse-rp/offline-model/. The setup script tests the model as
www-data and checks for a 384-dimension embedding before restarting
multiverse-gallery.service on port 5003.

The bundle includes BAAI/bge-small-en-v1.5 model and tokenizer files.
FastEmbed 0.6 or newer (before 1.0), ONNX Runtime and the OS packages needed
to install them are separate. On an isolated host, provide compatible wheels
or install those dependencies before disconnecting. Inference and model
validation use local files. See offline-model/MODEL-ATTRIBUTION.txt.

Open the Memory panel to see recall status and its prompt budget. Recall is
optional. Missing packages, a broken index, timeouts and unavailable matches
leave normal chat and rolling story memory available. The index is derived
from saved dialogue and stored separately from stories and Gallery assets.

If the index is corrupt, stop the unified service during maintenance, preserve
the old index as a separate diagnostic file, then start the same service to
rebuild from the saved transcript. Keep rp_cloud_save.json, its previous
snapshot, and private settings in place.
