@echo off
setlocal
cd /d "%~dp0"
if not exist "offline-model\model_optimized.onnx" (
  echo Bundled model not found. Extract the COMPLETE Windows ZIP first.
  pause
  exit /b 1
)
echo Multiverse RP - offline CPU semantic recall setup.
echo The model is already included; this installs only Python dependencies.
where py >nul 2>&1 || (echo Python launcher not found. Install standard Python 3.13 to enable semantic recall.& pause & exit /b 1)
if not exist "vector-runtime\Scripts\python.exe" (
  py -3.13 -m venv vector-runtime || (echo Could not create Python 3.13 vector environment.& pause & exit /b 1)
)
"vector-runtime\Scripts\python.exe" -c "from importlib.metadata import version; from fastembed import TextEmbedding; major, minor = (int(part) for part in version('fastembed').split('.')[:2]); assert major == 0 and minor >= 6" >nul 2>&1
if errorlevel 1 (
  "vector-runtime\Scripts\python.exe" -m pip install --upgrade "fastembed>=0.6,<1.0" || (echo FastEmbed installation failed.& pause & exit /b 1)
)
set "HF_HUB_OFFLINE=1"
"vector-runtime\Scripts\python.exe" -c "from pathlib import Path; from tempfile import TemporaryDirectory; from fastembed import TextEmbedding; cache=TemporaryDirectory(); m=TextEmbedding(model_name='BAAI/bge-small-en-v1.5', cache_dir=cache.name, specific_model_path=str(Path('offline-model').resolve()), local_files_only=True); v=next(iter(m.embed(['Offline semantic recall test']))); assert len(v)==384, 'Expected 384 embedding dimensions'; print('SUCCESS: offline CPU embedding dimensions:', len(v))"
if errorlevel 1 (echo Offline model failed to load. Check the output above.& pause & exit /b 1)
echo SUCCESS. Restart Multiverse RP to enable semantic recall.
pause
exit /b 0
