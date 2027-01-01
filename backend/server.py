"""Serves the page, and the files of two Forge extensions that Forge has no API for:

- the wildcards of sd-dynamic-prompts, to read and to save
- the tag lists of a1111-sd-webui-tagcomplete, to read

It also searches Civitai and downloads from there, which is in civitai.py.

Run "python backend/server.py", then open http://localhost:8000/. It needs
nothing but Python. Like Forge with --listen, it is open to the whole network
and asks for no password.

Where Forge is comes from config.toml. See config.example.toml.
"""

import argparse
import csv
import gzip
import hashlib
import json
import os
import socket
import threading
import tomllib
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from civitai import Civitai, bases
from errors import ApiError

ROOT = Path(__file__).resolve().parent.parent
CONFIG = ROOT / "config.toml"
# These are the defaults. main() puts in what config.toml and the command line say.
FORGE = ROOT.parent / "sd-webui-forge-neo"
FORGE_PORT = 7860
PORT = 8000

# The page uses these two folders. Nothing else in the repository is served.
SERVED = [ROOT / "website", ROOT / "vendored"]
MAX_BODY = 50 * 1024 * 1024

civitai = Civitai(FORGE / "models", ROOT / "civitai-key.txt")


def forge_options():
    """What is set in Forge's Settings tab."""
    try:
        return json.loads((FORGE / "config.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


# --- Wildcards ----------------------------------------------------------------


def wildcard_root():
    """The folder Dynamic Prompts reads, which a setting can move."""
    return Path(forge_options().get("wildcard_dir") or FORGE / "extensions" / "sd-dynamic-prompts" / "wildcards")


def list_wildcards():
    """The path of each text file below the folder, without ".txt"."""
    root = wildcard_root()
    if not root.is_dir():
        raise ApiError(404, f"There is no wildcards folder at {root}")
    paths = []
    for folder, subfolders, names in os.walk(root):
        # Dynamic Prompts skips these too.
        subfolders[:] = [name for name in subfolders if not name.startswith(".")]
        for name in names:
            if name.endswith(".txt"):
                paths.append((Path(folder) / name).relative_to(root).as_posix()[: -len(".txt")])
    return sorted(paths)


def list_structured_wildcards():
    """The names inside .yaml files. Python cannot read YAML by itself, so this
    uses the copy that the tag completion extension makes when Forge starts."""
    try:
        text = (tags_folder() / "temp" / "wc_yaml.json").read_text(encoding="utf-8")
        files = json.loads(text)
    except (OSError, ValueError):
        return []
    names = []

    def walk(value, path):
        if isinstance(value, dict):
            for key, inner in value.items():
                walk(inner, [*path, key])
        elif value:
            names.append("/".join(path))

    if isinstance(files, dict):
        for content in files.values():
            walk(content, [])
    return sorted(set(names))


def wildcard_file(path):
    root = wildcard_root().resolve()
    if not path or any(char in path for char in ':\\\0'):
        raise ApiError(400, "That is not the path of a wildcard")
    file = (root / f"{path}.txt").resolve()
    if not file.is_relative_to(root):
        raise ApiError(400, "That is not the path of a wildcard")
    if not file.is_file():
        raise ApiError(404, f"{path}.txt is no longer there")
    return file


def version_of(data):
    return hashlib.sha1(data).hexdigest()


def read_wildcard(path):
    data = wildcard_file(path).read_bytes()
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError:
        raise ApiError(415, f"{path}.txt is not UTF-8 text, so it cannot be edited here") from None
    return {"text": text.replace("\r\n", "\n"), "version": version_of(data)}


saving = threading.Lock()


def save_wildcard(path, text, version):
    """Replaces a file that exists. "version" is the one that was edited: if the
    file has changed since, nothing is saved. None saves regardless."""
    if not isinstance(text, str):
        raise ApiError(400, "There is no text to save")
    with saving:
        file = wildcard_file(path)
        old = file.read_bytes()
        if version is not None and version != version_of(old):
            raise ApiError(409, f"{path}.txt was changed by something else since you opened it")
        text = text.replace("\r\n", "\n")
        # A browser edits with \n only. The file keeps the line ends it had.
        if old.count(b"\r\n") * 2 > old.count(b"\n"):
            text = text.replace("\n", "\r\n")
        try:
            data = text.encode("utf-8")
        except UnicodeEncodeError:
            raise ApiError(400, "The text has a broken character in it") from None
        # Written beside the file and then swapped in, so that a crash cannot
        # leave half a file.
        draft = file.with_name(f".{file.name}.saving")
        try:
            draft.write_bytes(data)
            os.replace(draft, file)
        finally:
            draft.unlink(missing_ok=True)
    return {"version": version_of(data)}


# --- Tags ---------------------------------------------------------------------


def tags_folder():
    return FORGE / "extensions" / "a1111-sd-webui-tagcomplete" / "tags"


def read_tag_file(name):
    """Rows of name, type, how often it is used, and other names for it."""
    if not name or name == "None":
        return []
    file = tags_folder() / Path(name).name
    if not file.is_file():
        return []
    rows = []
    with file.open(encoding="utf-8", errors="replace", newline="") as lines:
        for row in csv.reader(lines):
            if not row or not row[0]:
                continue
            count = row[2] if len(row) > 2 else ""
            # The file of extra tags has a remark in place of the count.
            rows.append([row[0], int(count) if count.isdigit() else count, row[3] if len(row) > 3 else ""])
    return rows


tag_lock = threading.Lock()
tag_cache = {"key": None, "data": b""}


def tags():
    """The lists picked in Forge's settings, as compressed JSON."""
    options = forge_options()
    main = options.get("tac_tagFile", "danbooru.csv")
    extra = options.get("tac_extra.extraFile", "extra-quality-tags.csv")
    before = options.get("tac_extra.addMode", "Insert before") == "Insert before"
    # Faces such as ^_^, which keep their underscore. The setting's name is
    # misspelled in the extension as well.
    keep = options.get("tac_undersocreReplacementExclusionList", "")

    def stamp(name):
        file = tags_folder() / Path(name or "None").name
        return (name, file.stat().st_mtime_ns if file.is_file() else None)

    key = (stamp(main), stamp(extra), before, keep)
    with tag_lock:
        if tag_cache["key"] != key:
            files = [read_tag_file(extra), read_tag_file(main)]
            if not before:
                files.reverse()
            rows = {}
            for row in files[0] + files[1]:
                rows.setdefault(row[0], row)
            if not rows:
                raise ApiError(404, f"There are no tag files in {tags_folder()}")
            body = json.dumps({"keep": [face for face in keep.split(",") if face], "tags": list(rows.values())},
                              ensure_ascii=False, separators=(",", ":"))
            tag_cache["data"] = gzip.compress(body.encode("utf-8"), 6)
            tag_cache["key"] = key
        return tag_cache["data"]


# --- Serving ------------------------------------------------------------------


class Handler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    # Windows can have these wrong in its registry, and a browser refuses a
    # script that is not labeled as one.
    extensions_map = {
        **SimpleHTTPRequestHandler.extensions_map,
        ".js": "text/javascript",
        ".css": "text/css",
        ".svg": "image/svg+xml",
        ".woff2": "font/woff2",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        # Checked on each load, so that an edit to the page shows.
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def send_data(self, data, status=200, headers=None):
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        for name, value in (headers or {}).items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(data)

    def send_json(self, value, status=200, headers=None):
        self.send_data(json.dumps(value).encode("utf-8"), status, headers)

    def answer(self, work):
        try:
            work()
        except ApiError as error:
            self.send_json({"error": str(error)}, error.status)
        except OSError as error:
            if isinstance(error, ConnectionError):
                raise
            self.send_json({"error": error.strerror or str(error)}, 500)

    def route(self):
        """The path, and a function that gets a parameter."""
        url = urlsplit(self.path)
        query = parse_qs(url.query)
        return url.path, lambda name: query.get(name, [""])[0]

    def do_GET(self):
        route, get = self.route()
        if route == "/":
            self.send_response(HTTPStatus.FOUND)
            self.send_header("Location", "/website/")
            self.send_header("Content-Length", "0")
            self.end_headers()
        elif route == "/api/forge":
            self.send_json({"port": FORGE_PORT})
        elif route == "/api/wildcards":
            self.answer(lambda: self.send_json({"files": list_wildcards(), "structured": list_structured_wildcards()}))
        elif route == "/api/wildcard":
            self.answer(lambda: self.send_json(read_wildcard(get("path"))))
        elif route == "/api/tags":
            self.answer(lambda: self.send_data(tags(), headers={"Content-Encoding": "gzip"}))
        elif route == "/api/civitai/search":
            self.answer(lambda: self.send_json(civitai.search(
                get("text"), get("kind"), get("base"), get("sort"), get("nsfw") == "true", get("cursor"))))
        elif route == "/api/civitai/bases":
            self.answer(lambda: self.send_json({"bases": bases()}))
        elif route == "/api/civitai/downloads":
            self.answer(lambda: self.send_json({"downloads": civitai.downloads()}))
        elif self.is_served():
            super().do_GET()
        else:
            self.send_error(404)

    def do_HEAD(self):
        if self.is_served():
            super().do_HEAD()
        else:
            self.send_error(404)

    def body(self):
        """The JSON that came with a request to change something. None if it is
        turned down, which has then been answered."""
        # After a request that is turned down, its body is still unread.
        self.close_connection = True
        # A page on some other site must not be able to change files here.
        if urlsplit(self.headers.get("Origin", "")).netloc != self.headers.get("Host"):
            return self.send_json({"error": "Only this page can do that"}, 403)
        length = self.headers.get("Content-Length", "")
        if not length.isdigit() or int(length) > MAX_BODY:
            return self.send_json({"error": "That is too much text"}, 413)
        try:
            body = json.loads(self.rfile.read(int(length)))
        except ValueError:
            body = None
        if not isinstance(body, dict):
            return self.send_json({"error": "The request makes no sense"}, 400)
        return body

    def do_PUT(self):
        route, get = self.route()
        if route != "/api/wildcard":
            self.close_connection = True
            return self.send_error(404)
        body = self.body()
        if body is None:
            return
        if "text" not in body or "version" not in body:
            return self.send_json({"error": "The request makes no sense"}, 400)
        self.answer(lambda: self.send_json(save_wildcard(get("path"), body["text"], body["version"])))

    def do_POST(self):
        route, _ = self.route()
        if route not in ("/api/civitai/download", "/api/civitai/cancel"):
            self.close_connection = True
            return self.send_error(404)
        body = self.body()
        if body is None:
            return
        if route == "/api/civitai/download":
            self.answer(lambda: self.send_json(civitai.download(
                body.get("model"), body.get("version"), body.get("file"), body.get("nsfw") is True)))
        else:
            self.answer(lambda: self.send_json(civitai.cancel(body.get("id"))))

    def is_served(self):
        file = Path(self.translate_path(self.path)).resolve()
        return any(file.is_relative_to(folder) for folder in SERVED)

    def list_directory(self, path):
        self.send_error(404)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    # On Windows this would let two servers share the port, with either one
    # answering. Without it the second says that the port is taken.
    allow_reuse_address = os.name != "nt"
    address_family = socket.AF_INET6

    def server_bind(self):
        # IPv4 as well. "localhost" is tried as IPv6 first.
        self.socket.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 0)
        if os.name == "nt":
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()


def read_config():
    """What config.toml sets. Without the file, nothing."""
    try:
        config = tomllib.loads(CONFIG.read_text(encoding="utf-8-sig"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as error:
        raise SystemExit(f"Could not read {CONFIG.name}: {error}\n"
                         "Paths have to be in 'single quotes'.") from None
    types = {"forge": str, "models": str, "forge_port": int, "port": int}
    for name, value in config.items():
        if name not in types:
            raise SystemExit(f"{CONFIG.name} has an unknown setting: {name}")
        if type(value) is not types[name]:
            raise SystemExit(f"In {CONFIG.name}, {name} has to be " +
                             ("a number" if types[name] is int else "a path in 'single quotes'"))
    # A relative path is from the folder that config.toml is in.
    for name in ("forge", "models"):
        if name in config:
            config[name] = (ROOT / config[name]).resolve()
    return config


def main():
    global FORGE, FORGE_PORT
    config = read_config()
    parser = argparse.ArgumentParser(description="Serves Generator WebUI.",
                                     epilog="These go before what config.toml says.")
    parser.add_argument("--port", type=int, default=config.get("port", PORT), help="the port for the page")
    parser.add_argument("--forge", type=Path, default=config.get("forge", FORGE),
                        help="the folder of sd-webui-forge-neo")
    parser.add_argument("--forge-port", type=int, default=config.get("forge_port", FORGE_PORT),
                        help="the port that Forge is on")
    parser.add_argument("--models", type=Path, default=config.get("models"),
                        help="the folder that Forge has its models in, if not its own")
    options = parser.parse_args()
    FORGE = options.forge
    FORGE_PORT = options.forge_port
    civitai.models = options.models or FORGE / "models"
    for folder, name in ((FORGE, "forge"), (civitai.models, "models")):
        if not folder.is_dir():
            print(f'There is no folder at {folder}. Set "{name}" in {CONFIG.name}.', flush=True)
            break  # By default, the second is inside the first.
    try:
        server = Server(("::", options.port), Handler)
    except OSError:
        raise SystemExit(f"Port {options.port} is taken. Is another server still running?") from None
    print(f"Generator WebUI is at http://localhost:{options.port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        civitai.stop()


if __name__ == "__main__":
    main()
