"""Optional story-scoped semantic recall for Multiverse RP.

Uses local FastEmbed (if installed), sqlite3 and the existing saved transcript.
No remote embedding API, no changes to the RP JSON, no extra web service.
If the embedding package/model is missing, RP continues normally.
"""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import site
import sqlite3
import struct
import sys
import threading
from contextlib import closing, contextmanager
from pathlib import Path

MODEL = 'BAAI/bge-small-en-v1.5'
MAX_QUERY_CHARS = 2800
CHUNK_CHARS = 1400
CHUNK_OVERLAP = 150
MAX_MESSAGE_CHUNKS = 16


def _fastembed_import():
    # The separate Linux venv avoids modifying DietPi's system Python or unit file.
    if os.name == 'nt':
        # Optional standalone venv, not bundled in the shareable Windows ZIP.
        root = Path(__file__).resolve().parent.parent / 'vector-runtime'
        folder = root / 'Lib' / 'site-packages'
        if folder.is_dir():
            site.addsitedir(str(folder))
    else:
        version = f'python{sys.version_info.major}.{sys.version_info.minor}'
        root = Path(os.environ.get('MULTIVERSE_VECTOR_VENV', '/opt/multiverse-embeddings'))
        candidates = [root / 'lib' / version / 'site-packages', root / 'lib64' / version / 'site-packages']
        for folder in candidates:
            if folder.is_dir():
                site.addsitedir(str(folder))
    from fastembed import TextEmbedding  # imported only when semantic index is enabled
    return TextEmbedding


# Ported from reply-parser.js REPLY_LITERALS so code-fence/backtick runs and quoted
# spans match identically (e.g. `` opens/closes only on ``, 5'10" and Mara's/Éva's do not start spans).
_QUOTED_LITERAL_RE = re.compile(
    r'(?<!`)(`+)(?!`)[\s\S]*?(?:(?<!`)\1(?!`)|$)'
    r'|(?<!\d)"(?:\\[\s\S]|[^"\\])*(?:"|\\?$)'
    r'|“[^”]*(?:”|$)'
    r'|‘[^’\r\n]*(?:’|$)'
    r'|(?<![^\W_])\'(?:\\.|[^\'\\\r\n])*(?:\'|\\?$)'
)
_SCENE_HEADER_RE = re.compile(r'^\s*\*{0,3}\[\s*(?:🕰️?|⏰|🕒)[^\]\r\n]{0,320}\]\*{0,3}\s*', re.UNICODE)
_LEADING_ASSISTANT_RE = re.compile(r'^\s*<[｜|]assistant[｜|]>\s*', re.IGNORECASE)
_ROLE_END_RE = re.compile(r'<[｜|](?:end[▁_]of[▁_]sentence|user|assistant|system)[｜|]>', re.IGNORECASE)
_SCENE_PROMPT_START = '[Scene clock — keep the single bracketed header'
_WRAPPED_SCENE_ITALIC_RE = re.compile(r'^(\*\[\s*(?:🕰️?|⏰|🕒)[^\]\r\n]{1,320}\])([^\s*][\s\S]*)\*$', re.UNICODE)
_FIRST_THINK_TAG_RE = re.compile(r'<(/?)(think|thinking|reasoning|analysis)\s*>', re.IGNORECASE)
_OPEN_THINK_RE = re.compile(r'<(think|thinking|reasoning|analysis)\b[^>]*>', re.IGNORECASE)
_SCENE_LINE_RE = re.compile(r'^[ \t]*\*{0,3}\[\s*(?:🕰️?|⏰|🕒)([^\]\r\n]{1,320})\]\*{0,3}[ \t]*\r?\n?', re.MULTILINE | re.UNICODE)


def _mask_literals(text):
    if '<' not in text:
        return text
    # Mask backtick and quoted spans with equal-length text so literal tags never strip narration.
    return _QUOTED_LITERAL_RE.sub(lambda m: m.group(0).replace('<', ' '), text)


def _clean_assistant_end(text):
    if '<' in text:
        text = _LEADING_ASSISTANT_RE.sub('', text, count=1)
        match = _ROLE_END_RE.search(_mask_literals(text))
        if match:
            suffix = text[match.end():]
            text = text[:match.start()].rstrip() + (suffix.strip() if re.fullmatch(r'\*{1,3}\s*', suffix) else '')
    idx = text.find(_SCENE_PROMPT_START)
    if idx >= 0 and not text[text.rfind('\n', 0, idx) + 1:idx].strip():
        return text[:idx].rstrip()
    return text


def _strip_leading_scene_headers(text):
    value = text
    while True:
        stripped = _SCENE_HEADER_RE.sub('', value, count=1)
        if stripped == value:
            break
        value = stripped
    return value


def _strip_assistant_thinking(text):
    raw = _clean_assistant_end(text)
    raw = _WRAPPED_SCENE_ITALIC_RE.sub(
        lambda m: m.group(1) + '*\n\n' + m.group(2) + ('*' if m.group(2).endswith('*') and not m.group(2).endswith('**') else ''),
        raw,
        count=1,
    )
    body = _strip_leading_scene_headers(raw).lstrip()
    masked = _mask_literals(body)
    first = _FIRST_THINK_TAG_RE.search(masked)
    if first and first.group(1) == '/' and not body[:first.start()].endswith(('"', "'", '“', '‘', '`')):
        body = body[first.end():].lstrip()
        masked = _mask_literals(body)
    visible_parts = []
    while True:
        tag = _OPEN_THINK_RE.search(masked)
        if not tag:
            break
        visible_parts.append(body[:tag.start()])
        body = body[tag.end():]
        end = re.search(rf'</{re.escape(tag.group(1))}\s*>', _mask_literals(body), re.IGNORECASE)
        if not end:
            boundary = len(body)
            if not ''.join(visible_parts).strip():
                for match in _SCENE_LINE_RE.finditer(body):
                    header_inner = match.group(1)
                    if re.search(r'\b\d{1,2}:\d{2}\b', header_inner) and '|' in header_inner and body[match.end():].strip():
                        boundary = match.start()
            body = body[boundary:]
            break
        body = body[end.end():]
        masked = _mask_literals(body)
    value = (''.join(visible_parts) + body).lstrip()
    return _strip_leading_scene_headers(value).strip()


def _visible_text(text, role='assistant'):
    value = str(text or '')
    if role != 'assistant':
        return value.strip()
    return _strip_assistant_thinking(value)


def _chunks(text, role='assistant'):
    text = _visible_text(text, role)
    if not text:
        return []
    result = []
    start = 0
    for _ in range(MAX_MESSAGE_CHUNKS):
        if start >= len(text):
            break
        end = min(len(text), start + CHUNK_CHARS)
        if end < len(text):
            boundary = max(text.rfind('. ', start + 700, end), text.rfind('\n', start + 700, end))
            if boundary > start + 700:
                end = boundary + 1
        result.append(text[start:end])
        if end >= len(text):
            break
        start = max(start + 1, end - CHUNK_OVERLAP)
    return result


def _unit_vector(vector):
    values = [float(x) for x in vector]
    norm = math.sqrt(sum(x*x for x in values)) or 1.0
    return [value / norm for value in values]


def _serialize_vector(vector):
    unit_vector = _unit_vector(vector)
    return struct.pack('<%sf' % len(unit_vector), *unit_vector)


def _dot(query_vector, stored):
    if len(stored) != 4 * len(query_vector):
        return -1.0
    stored_vector = struct.unpack('<%sf' % len(query_vector), stored)
    similarity = sum(a*b for a, b in zip(query_vector, stored_vector))
    return max(-1.0, min(1.0, similarity)) if math.isfinite(similarity) else -1.0


class VectorMemory:
    def __init__(self, private_dir: Path, snapshot_path: Path, *, embedding_factory=None):
        self.private_dir = Path(private_dir)
        self.snapshot_path = Path(snapshot_path)
        self.db_path = self.private_dir / 'vector-index.sqlite3'
        self.model_dir = self.private_dir / 'vector-models'
        self.embedding_factory = embedding_factory
        self.model = None
        self.model_lock = threading.Lock()
        self.db_lock = threading.Lock()
        self.event = threading.Event()
        self.processing = False
        self.error = ''
        self.indexed = 0
        self._generation = 0
        self.available = embedding_factory is not None
        if embedding_factory is None:
            try:
                self.embedding_factory = _fastembed_import()
                self.available = True
            except Exception as exc:
                self.error = 'Local FastEmbed unavailable: ' + str(exc).split('\n', 1)[0][:160]
        if self.available:
            try:
                self.private_dir.mkdir(parents=True, exist_ok=True)
                self._setup_db()
                self.worker = threading.Thread(target=self._worker, name='multiverse-vector-index', daemon=True)
                self.worker.start()
            except (OSError, RuntimeError, sqlite3.Error) as exc:
                self.available = False
                self.error = 'Semantic index unavailable: ' + str(exc)[:160]
                print('[multiverse vector]', self.error, flush=True)
            else:
                self.schedule()

    def _connect(self):
        return sqlite3.connect(self.db_path, timeout=1)

    @contextmanager
    def _database(self):
        with self.db_lock, closing(self._connect()) as db, db:
            yield db

    def _setup_db(self):
        with self._database() as db:
            db.execute('CREATE TABLE IF NOT EXISTS excerpts ('
                       'thread_id TEXT NOT NULL, chunk_id TEXT NOT NULL, mid TEXT NOT NULL, '
                       'position INTEGER NOT NULL, role TEXT NOT NULL, content TEXT NOT NULL, '
                       'digest TEXT NOT NULL, vector BLOB NOT NULL, PRIMARY KEY(thread_id, chunk_id))')
            db.execute('CREATE INDEX IF NOT EXISTS by_story ON excerpts(thread_id)')
            # Invalidate the index on embedding-model changes; keep story data untouched.
            db.execute('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT)')
            old = db.execute("SELECT value FROM meta WHERE key='model'").fetchone()
            if old and old[0] != MODEL:
                db.execute('DELETE FROM excerpts')
            db.execute("INSERT OR REPLACE INTO meta(key,value) VALUES('model',?)", (MODEL,))

    def _load_model(self):
        if self.model is None:
            # Prefer the exact bundled ONNX model; this path NEVER talks to HF.
            # Linux keeps it outside Apache. Windows keeps it beside the launcher.
            if os.name == 'nt':
                bundled = Path(__file__).resolve().parent.parent / 'offline-model'
            else:
                bundled = self.private_dir / 'offline-model'
            required = ('model_optimized.onnx', 'tokenizer.json', 'config.json',
                        'tokenizer_config.json', 'special_tokens_map.json')
            self.model_dir.mkdir(parents=True, exist_ok=True)
            if all((bundled / name).is_file() for name in required):
                self.model = self.embedding_factory(
                    model_name=MODEL, cache_dir=str(self.model_dir),
                    specific_model_path=str(bundled), local_files_only=True)
            else:
                # Existing installs may already have the model in FastEmbed's
                # local cache. Never silently download it during an RP exchange.
                self.model = self.embedding_factory(
                    model_name=MODEL, cache_dir=str(self.model_dir),
                    local_files_only=True)
        return self.model

    def schedule(self, rebuild=False):
        if not self.available:
            return False
        if rebuild:
            with self._database() as db:
                self._generation += 1
                db.execute('DELETE FROM excerpts')
        self.event.set()
        return True

    def _worker(self):
        while True:
            self.event.wait()
            self.event.clear()
            self.processing = True
            try:
                self._reconcile()
                self.error = ''
            except Exception as exc:
                self.error = type(exc).__name__ + ': ' + str(exc)[:180]
                print('[multiverse vector] indexing failed:', self.error, flush=True)
            finally:
                self.processing = False

    def _reconcile(self):
        if not self.snapshot_path.is_file():
            return
        with self.db_lock:
            generation = self._generation
        snapshot = json.loads(self.snapshot_path.read_text(encoding='utf-8'))
        threads = snapshot.get('threads', [])
        if not isinstance(threads, list):
            return
        desired = {}
        for thread in threads:
            if not isinstance(thread, dict) or not isinstance(thread.get('id'), str):
                continue
            tid = thread['id'][:150]
            history = thread.get('history', [])
            if not isinstance(history, list):
                continue
            for position, msg in enumerate(history):
                if not isinstance(msg, dict) or msg.get('role') not in ('user','assistant'):
                    continue
                mid = str(msg.get('mid') or 'legacy-' + str(position))[:150]
                role = msg['role']
                for idx, piece in enumerate(_chunks(msg.get('text',''), role)):
                    chunk_id = mid + ':' + str(idx)
                    digest = hashlib.sha256((role + '\x00' + piece).encode('utf-8')).hexdigest()
                    desired[(tid, chunk_id)] = (tid, chunk_id, mid, position, role, piece, digest)
        with self._database() as db:
            if self._generation != generation:
                return
            stored = {(tid,cid):(digest,pos) for tid,cid,digest,pos in db.execute('SELECT thread_id,chunk_id,digest,position FROM excerpts')}
        changed = [v for key,v in desired.items() if stored.get(key) != (v[-1],v[3])]
        removed = [key for key in stored if key not in desired]
        if changed:
            # Release the model lock between batches so recall can skip a busy model without
            # unnecessarily competing with the entire first index build.
            for begin in range(0, len(changed), 32):
                batch = changed[begin:begin+32]
                with self.model_lock:
                    model = self._load_model()
                    encoded = list(model.embed([r[5] for r in batch], batch_size=16))
                with self._database() as db:
                    if self._generation != generation:
                        return
                    db.executemany('INSERT OR REPLACE INTO excerpts '
                                   '(thread_id,chunk_id,mid,position,role,content,digest,vector) '
                                   'VALUES (?,?,?,?,?,?,?,?)',
                                   [(*row, _serialize_vector(embedding)) for row,embedding in zip(batch, encoded)])
        if removed:
            with self._database() as db:
                if self._generation != generation:
                    return
                db.executemany('DELETE FROM excerpts WHERE thread_id=? AND chunk_id=?', removed)
        self.indexed = len(desired)

    def status(self):
        count = 0
        if self.available:
            try:
                with self._database() as db:
                    count = db.execute('SELECT COUNT(*) FROM excerpts').fetchone()[0]
            except (OSError, sqlite3.Error):
                pass
        ready = self.available and not self.error and (self.model is not None or count == 0)
        return {'available':self.available, 'ready':ready, 'modelLoaded':self.model is not None,
                'indexing':self.processing, 'chunks':count, 'model':MODEL, 'error':self.error}

    def search(self, thread_id, query, exclude_mids=(), limit=4):
        if not self.available or self.error:
            return []
        if not isinstance(thread_id, str) or not thread_id or len(thread_id) > 150:
            raise ValueError('Invalid story ID')
        if not isinstance(query, str) or not query.strip() or len(query) > MAX_QUERY_CHARS:
            raise ValueError('Invalid search text')
        if not isinstance(exclude_mids, (list, tuple)):
            raise ValueError('Invalid excluded message IDs')
        excluded = set(str(mid) for mid in exclude_mids[:80] if isinstance(mid,str))
        limit = max(1, min(6, int(limit)))
        with self._database() as db:
            rows = db.execute('SELECT mid,position,role,content,vector FROM excerpts WHERE thread_id=?', (thread_id,)).fetchall()
        if not rows:
            return []
        if not self.model_lock.acquire(blocking=False):
            return []
        try:
            model = self._load_model()
            vectors = model.query_embed(query) if hasattr(model, 'query_embed') else model.embed([query])
            query_vector = _unit_vector(next(iter(vectors)))
        finally:
            self.model_lock.release()
        candidates = []
        seen = set()
        for mid, position, role, content, vector in rows:
            if mid in excluded:
                continue
            score = _dot(query_vector, vector)
            candidates.append((score,mid,position,role,content))
        candidates.sort(key=lambda x: x[0], reverse=True)
        results = []
        for score,mid,position,role,content in candidates:
            if mid in seen or score < 0.38:
                continue
            seen.add(mid)
            results.append({'mid':mid, 'position':position, 'role':role, 'text':content, 'score':round(score,3)})
            if len(results) >= limit:
                break
        return results
