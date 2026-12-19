MULTIVERSE RP — WINDOWS PORTABLE — BUNDLED OFFLINE BGE MODEL
27 November 2026

The full BAAI/bge-small-en-v1.5 ONNX model is included in:
  Multiverse RP\offline-model\
No Hugging Face model download is required.

HOW TO USE
1. Extract the COMPLETE 'Multiverse RP' folder together (do not extract only
   the EXE/BAT files). Preserve app, server, Data, offline-model and scripts.
2. Start normally with 'Start Multiverse RP.bat'. The app remains usable
   without semantic recall. The portable Python runtime itself is set up
   using Setup Runtime.bat if necessary; on a fresh PC it may download the
   official Python package unless you supply that Python ZIP separately.
3. ONE-TIME ONLY, for semantic recall: run 'Setup Semantic Recall.bat'.
   This creates a separate vector-runtime virtual environment for Python
   3.13 using the installed py launcher, and installs FastEmbed/ONNX Runtime.
   This is different from downloading the model: only Python dependencies
   may require internet on first setup.
4. Close/restart Multiverse RP and open Memory > Semantic Recall.
   The backend loads offline-model directly, with local_files_only=True.

Your private stories, settings, avatars and media remain under Data/.
No private data is bundled in this ZIP. The model works on CPU; no GPU.

NOT A FULLY AIR-GAPPED WINDOWS RUNTIME
This archive includes the model files, NOT platform-specific FastEmbed
wheels, ONNX Runtime binaries, or the official embeddable Python runtime.
A fresh computer may still require network to install those once.

MODEL CREDIT / LICENSE
See offline-model/MODEL-ATTRIBUTION.txt. BAAI/Qdrant, MIT license.
