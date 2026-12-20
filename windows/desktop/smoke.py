from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
from subprocess import CREATE_NO_WINDOW, run
from tempfile import TemporaryDirectory
from threading import Thread


HERE = Path(__file__).resolve().parent
APP = HERE.parents[1] / "linux/multiverse-rp"


class Fixture(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/error":
            self.send_error(503)
        elif self.path == "/refresh-check":
            self.send_fixture("text/html", "no-store",
                              b'<!doctype html><script src="/refresh-probe.js"></script>')
        elif self.path == "/refresh-probe.js":
            self.server.refresh_requests += 1
            version = self.server.refresh_requests
            self.send_fixture("application/javascript", "public, max-age=86400, immutable",
                              f"window.refreshVersion = {version};".encode())
        else:
            super().do_GET()

    def send_fixture(self, content_type, cache_control, body):
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", cache_control)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


with TemporaryDirectory(dir=HERE, ignore_cleanup_errors=True) as temp:
    profile = Path(temp)
    card = profile / "fixture.json"
    card.write_text(json.dumps({
        "spec": "chara_card_v2",
        "spec_version": "2.0",
        "data": {
            "name": "Desktop Fixture",
            "description": "An observant librarian.",
            "first_mes": "Hello.",
            "extensions": {"multiverse_rp": {"pinned_facts": ["The library opens at nine."]}},
        },
    }), encoding="utf-8")
    with ThreadingHTTPServer(("127.0.0.1", 0), partial(Fixture, directory=str(APP))) as server:
        server.refresh_requests = 0
        worker = Thread(target=server.serve_forever, daemon=True)
        worker.start()
        address = f"http://127.0.0.1:{server.server_port}/"
        try:
            result = run([str(HERE / "build/MultiverseDesktopSmoke.exe"), temp, address, str(card)],
                         timeout=65, capture_output=True, text=True, creationflags=CREATE_NO_WINDOW)
            print(result.stdout, end="")
            if result.stderr:
                print(result.stderr, end="")
            result.check_returncode()
        finally:
            server.shutdown()
            worker.join()
            screenshot = profile / "connect.png"
            if screenshot.exists():
                (HERE / "build/connect.png").write_bytes(screenshot.read_bytes())
