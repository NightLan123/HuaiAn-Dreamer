"""Feed synthetic in-memory HTTP reads from the Python app to the DOM test. No bridges."""
import json
import os
from pathlib import Path
from http.server import ThreadingHTTPServer
import subprocess
import sys
import tempfile
import threading
import urllib.request
import re

root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(root))


def check():
    with tempfile.TemporaryDirectory() as work:
        os.environ["HUAIAN_DATA_HOME"] = str(Path(work) / ".local-home")
        from persona.server import Runtime, Handler
        app = Runtime(str(Path(work) / "data"), root, preview=False, headless=False)
        with ThreadingHTTPServer(("127.0.0.1", 0), Handler) as http:
            http.app = app
            app.port = http.server_port
            thread = threading.Thread(target=http.serve_forever, daemon=True)
            thread.start()
            try:
                def read(path):
                    req = urllib.request.Request(f"http://127.0.0.1:{app.port}" + path,
                        headers={"Cookie": f"persona_session_{app.port}={app.token}"})
                    with urllib.request.urlopen(req, timeout=8) as response:
                        return response.read()
                page = read("/").decode()
                assert 'src="/src/app/veranda.js"' in page and "__APP_BUILD__" not in page
                assets = set(re.findall(r'(?:href|src)="(/(?:src|public)/[^"]+)"', page))
                for url in assets:
                    assert read(url) == (root / "ui-shell" / url[1:]).read_bytes()
                assert read("/legacy")
                adapter = (root / "ui-shell/src/adapters/PMMAdapter.js").read_text()
                endpoints = re.findall(r"['`](/api/[^'`]+)['`]", adapter.split('const endpoints = [', 1)[1].split('];', 1)[0])
                assert len(endpoints) == 17
                inputs = {}
                for ep in ['/api/bootstrap', *endpoints]:
                    path = ep.replace('${encodedScope}', 'private%3Aweb%3Aowner')
                    data = json.loads(read(path))
                    if isinstance(data, dict) and "csrf" in data:
                        data["csrf"] = "synthetic"
                    inputs[path] = data
                print(f'PASS: {len(assets)} static references, legacy entry and {len(endpoints)} read endpoints', flush=True)
            finally:
                http.shutdown()
                thread.join()
                app.close()
        subprocess.run(["node", "tests/veranda_dom.js"], input=json.dumps(inputs), text=True, cwd=root, check=True)


if __name__ == '__main__':
    check()
