"""Searches Civitai, and downloads LoRAs and checkpoints into Forge's folders.

Made from https://github.com/SlopHobbyist/civit-search and
https://github.com/SlopHobbyist/civit-dl. As with civit-dl, a model gets a folder
of its own with a preview image and a .json file beside it, both of which Forge
reads.

The page only ever names a model by its numbers. Addresses come from Civitai, and
the API key is never sent to the page.
"""

import hashlib
import http.client
import json
import os
import queue
import re
import shutil
import threading
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlsplit

from errors import ApiError

# civitai.com has the same API, but its pages leave out what is not safe for work.
SITE = "https://civitai.red"
# Civitai turns away the name that Python gives itself.
AGENT = "model-downloader/1.0"
TIMEOUT = 30

# For each list in the page: the types Civitai has for it, and the folder.
KINDS = {
    "loras": (("LORA", "LoCon", "DoRA"), "Lora"),
    "checkpoints": (("Checkpoint",), "Stable-diffusion"),
}
SORTS = ("Most Downloaded", "Highest Rated", "Newest")
# A version can also hold training images, configs and the like.
FILE_TYPES = ("Model", "Pruned Model", "Diffusion Model", "UNet")
EXTENSIONS = (".safetensors", ".sft", ".gguf", ".ckpt", ".pt")
PAGE_SIZE = 30
# Left free on the disk after a download.
SPARE = 2 * 1024**3


# --- Asking Civitai -----------------------------------------------------------


def reason(error):
    """What Civitai says went wrong, or ''."""
    try:
        body = json.loads(error.read(10_000))
        text = body.get("message") or body.get("error")
        return text if isinstance(text, str) else ""
    except (OSError, ValueError, AttributeError, http.client.HTTPException):
        return ""


def connect(url, key=None, start=0):
    request = urllib.request.Request(url, headers={"User-Agent": AGENT})
    if start:
        request.add_header("Range", f"bytes={start}-")
    if key:
        # A download is redirected to a file host, which must not get the key.
        request.add_unredirected_header("Authorization", f"Bearer {key}")
    return urllib.request.urlopen(request, timeout=TIMEOUT)


def ask(path, parameters=None):
    url = f"{SITE}/api/v1/{path}"
    if parameters:
        url += "?" + urlencode(parameters, doseq=True)
    try:
        with connect(url) as answer:
            return json.load(answer)
    except urllib.error.HTTPError as error:
        if error.code == 404:
            raise ApiError(404, "Civitai has no such model") from None
        raise ApiError(502, f"Civitai answered with error {error.code}. {reason(error)}".strip()) from None
    except (OSError, http.client.HTTPException):
        raise ApiError(502, "No answer from Civitai") from None
    except ValueError:
        raise ApiError(502, "Civitai's answer makes no sense") from None


# --- Names and files ----------------------------------------------------------


def clean(text, limit=90):
    """A name that Windows takes. The limit keeps the whole path short enough."""
    text = re.sub(r'[\\/*?:"<>|\x00-\x1f]', "", text or "")[:limit].strip().rstrip(". ")
    if re.fullmatch(r"(con|prn|aux|nul|com\d|lpt\d)(\..*)?", text, re.IGNORECASE):
        text = f"_{text}"
    return text


def names_for(model, version):
    """The names a file can get, best first. A second version of a model, or a
    model with the name of another, gets a longer one."""
    name = clean(model.get("name")) or f"Model {model['id']}"
    short = clean(name, 55)
    names = [name, f"{short} - {clean(version.get('name'), 30)}", f"{short} - {version['id']}"]
    return [clean(name) for name in names]


def size_of(file):
    return round((file.get("sizeKB") or 0) * 1024)


def usable_files(version):
    """The main file first."""
    files = [
        file for file in version.get("files") or []
        if file.get("type") in FILE_TYPES and Path(file.get("name") or "").suffix.lower() in EXTENSIONS
    ]
    return sorted(files, key=lambda file: not file.get("primary"))


def kind_of(model):
    for kind, (types, _) in KINDS.items():
        if model.get("type") in types:
            return kind
    return None


class Library:
    """What one of Forge's folders holds at the moment."""

    def __init__(self, root):
        self.files = {}
        for folder, _, names in os.walk(root):
            for name in names:
                stem, extension = os.path.splitext(name)
                if extension.lower() in EXTENSIONS:
                    path = os.path.join(folder, name)
                    try:
                        self.files.setdefault(stem.casefold(), []).append((os.stat(path).st_size, path))
                    except OSError:
                        continue

    def has_name(self, stem):
        return stem.casefold() in self.files

    def like(self, model, version, file):
        """The paths of files that look to be this one. Goes by the exact size and
        the name, which can be the one that the file has on Civitai. Two versions
        of a model can be alike in both, which only same() can tell."""
        names = {name.casefold() for name in [*names_for(model, version), Path(file["name"]).stem]}
        return [path for name in names for size, path in self.files.get(name, ()) if size == size_of(file)]


def same(path, file):
    """Reads all of a file on the disk, which takes seconds for a checkpoint."""
    expected = (file.get("hashes") or {}).get("SHA256")
    if not expected:
        return True
    with open(path, "rb") as data:
        return hashlib.file_digest(data, "sha256").hexdigest() == expected.lower()


# --- Searching ----------------------------------------------------------------


def pictures(version, nsfw):
    """Those that may be shown. Level 1 is safe for work."""
    return [image for image in version.get("images") or [] if image.get("url") and (nsfw or image.get("nsfwLevel") == 1)]


def still(image, options):
    """The address of a picture at some size. For a video, one frame of it."""
    url = image["url"]
    if image.get("type") == "video":
        url = url.rsplit(".", 1)[0] + ".jpeg"
        options = f"anim=false,transcode=true,{options}"
    return url.replace("/original=true/", f"/{options}/")


def describe(model, library, nsfw):
    """The parts of a model that the page shows, or None if there is no file to
    download."""
    versions = []
    for version in model.get("modelVersions") or []:
        files = usable_files(version)
        if not files:
            continue
        paid = version.get("paidAccess") or {}
        versions.append({
            "id": version["id"],
            "name": version.get("name") or "",
            "base": version.get("baseModel") or "",
            "date": (version.get("publishedAt") or "")[:10],
            "words": version.get("trainedWords") or [],
            "about": version.get("description") or "",
            "early": bool(paid),
            "earlyEnd": (paid.get("endsAt") or "")[:10],
            "images": [still(image, "width=450") for image in pictures(version, nsfw)[:10]],
            "files": [{
                "id": file["id"],
                "name": file["name"],
                "size": size_of(file),
                "here": bool(library.like(model, version, file)),
            } for file in files],
        })
    if not versions:
        return None
    return {
        "id": model["id"],
        "kind": kind_of(model),
        "name": model.get("name") or "",
        "type": model.get("type"),
        "creator": (model.get("creator") or {}).get("username") or "",
        "downloads": (model.get("stats") or {}).get("downloadCount") or 0,
        "about": model.get("description") or "",
        "url": f"{SITE}/models/{model['id']}",
        "versions": versions,
    }


def named_in(text):
    """The numbers of the model and version that a link or a hash stands for, or
    None if the text is neither."""
    if re.match(r"(https?://)?(www\.)?civitai\.(com|red)/", text, re.IGNORECASE):
        found = re.search(r"/(?:download/models|model-versions)/(\d+)", text)
        if found:
            return ask(f"model-versions/{found[1]}").get("modelId"), int(found[1])
        found = re.search(r"/models/(\d+)", text)
        if not found:
            raise ApiError(400, "That link is not to a model")
        version = parse_qs(urlsplit(text).query).get("modelVersionId", [""])[0]
        return int(found[1]), int(version) if version.isdecimal() else None
    # The lengths of the hashes that Civitai and Forge use.
    if re.fullmatch(r"[0-9a-f]+", text, re.IGNORECASE) and re.search(r"\d", text) and len(text) in (8, 10, 12, 64):
        try:
            version = ask(f"model-versions/by-hash/{text}")
        except ApiError as error:
            if error.status == 404:
                return None
            raise
        return version.get("modelId"), version.get("id")
    return None


def leaves_out(model, unwanted):
    texts = [model.get("name") or "", *(tag for tag in model.get("tags") or [] if isinstance(tag, str))]
    return any(word in text.lower() for word in unwanted for text in texts)


base_models = []


def bases():
    """The base models that Civitai can filter by."""
    if not base_models:
        base_models[:] = ask("enums").get("ActiveBaseModel") or []
    return base_models


class Civitai:
    """"models" is Forge's models folder, and "key_file" holds the API key."""

    def __init__(self, models, key_file):
        self.models = Path(models)
        self.key_file = Path(key_file)
        self.lock = threading.Lock()
        self.jobs = []
        self.waiting = queue.Queue()
        self.worker = None
        self.count = 0

    def root(self, kind):
        return self.models / KINDS[kind][1]

    def key(self):
        """Read each time, so that a new key needs no restart."""
        try:
            return self.key_file.read_text(encoding="utf-8-sig").strip()
        except (OSError, ValueError):
            return ""

    def search(self, text, kind, base, sort, nsfw, cursor):
        """{ models, cursor, version }. The cursor gets the next page, and the
        version is the one that a link or a hash was for."""
        if kind not in KINDS:
            raise ApiError(400, "There is no such type of model")
        text = text.strip()
        named = named_in(text)
        if named:
            model = ask(f"models/{named[0]}")
            if not kind_of(model):
                raise ApiError(400, f"That is a {model.get('type')}. Only LoRAs and checkpoints can be downloaded.")
            shown = describe(model, Library(self.root(kind_of(model))), nsfw)
            if not shown:
                raise ApiError(404, "That model has no file to download")
            return {"models": [shown], "cursor": None, "version": named[1]}

        words = text.split()
        unwanted = [word[1:].lower() for word in words if word.startswith("-") and len(word) > 1]
        parameters = {"limit": PAGE_SIZE, "types": KINDS[kind][0], "nsfw": "true" if nsfw else "false"}
        wanted = " ".join(word for word in words if not word.startswith("-"))
        if wanted:
            parameters["query"] = wanted
        if base:
            parameters["baseModels"] = base
        if sort in SORTS:
            parameters["sort"] = sort

        library = Library(self.root(kind))
        found = []
        # Leaving models out can empty a page, so this may take a few.
        for _ in range(4):
            if cursor:
                parameters["cursor"] = cursor
            page = ask("models", parameters)
            for model in page.get("items") or []:
                shown = None if leaves_out(model, unwanted) else describe(model, library, nsfw)
                if shown:
                    found.append(shown)
            cursor = (page.get("metadata") or {}).get("nextCursor")
            if not cursor or len(found) >= PAGE_SIZE // 3:
                break
        return {"models": found, "cursor": cursor, "version": None}

    # --- Downloading ----------------------------------------------------------

    def downloads(self):
        with self.lock:
            return [job.shown() for job in self.jobs]

    def download(self, model_id, version_id, file_id, nsfw):
        """Puts a file in the queue."""
        if not all(type(number) is int for number in (model_id, version_id, file_id)):
            raise ApiError(400, "The request makes no sense")
        if not self.key():
            raise ApiError(400, f"Civitai needs an API key for downloads. Put yours in {self.key_file.name}")
        model = ask(f"models/{model_id}")
        kind = kind_of(model)
        version = next((entry for entry in model.get("modelVersions") or [] if entry["id"] == version_id), None)
        file = next((entry for entry in usable_files(version or {}) if entry["id"] == file_id), None)
        if not kind or not file:
            raise ApiError(404, "Civitai no longer has that file")
        if "Danger" in (file.get("virusScanResult"), file.get("pickleScanResult")):
            raise ApiError(400, "Civitai's scan found this file to be dangerous, so it is not downloaded")
        for path in Library(self.root(kind)).like(model, version, file):
            if same(path, file):
                raise ApiError(409, f"You already have that file, at {Path(path).relative_to(self.models).as_posix()}")
        with self.lock:
            if any(job.file["id"] == file_id and job.status in ("queued", "downloading") for job in self.jobs):
                raise ApiError(409, "That file is already being downloaded")
            self.count += 1
            job = Job(self.count, self, kind, model, version, file, nsfw)
            self.jobs.append(job)
            if not self.worker:
                self.worker = threading.Thread(target=self.work, daemon=True)
                self.worker.start()
        self.waiting.put(job)
        return job.shown()

    def cancel(self, job_id):
        """Stops a download, or takes one that has ended off the list."""
        with self.lock:
            for job in self.jobs:
                if job.id == job_id:
                    job.canceled.set()
                    if job.status != "downloading":
                        self.jobs.remove(job)
                    break
        return {}

    def work(self):
        """One file at a time, so that each has the whole connection."""
        while True:
            job = self.waiting.get()
            with self.lock:
                if job.canceled.is_set():
                    continue
                job.status = "downloading"
            try:
                job.run()
                job.status = "done"
            except Canceled:
                with self.lock:
                    if job in self.jobs:
                        self.jobs.remove(job)
            except Exception as error:  # The worker has to outlive any one file.
                job.error = (isinstance(error, OSError) and error.strerror) or str(error) or type(error).__name__
                job.status = "failed"

    def stop(self):
        """Ends what is running, so that no half of a file is left behind."""
        with self.lock:
            running = [job for job in self.jobs if job.status in ("queued", "downloading")]
            for job in running:
                job.canceled.set()
        for job in running:
            if job.status == "downloading":
                job.ended.wait(5)


class Canceled(Exception):
    pass


class Dropped(Exception):
    """The connection was lost."""


class Job:
    def __init__(self, number, civitai, kind, model, version, file, nsfw):
        self.id = number
        self.civitai = civitai
        self.kind = kind
        self.model = model
        self.version = version
        self.file = file
        self.nsfw = nsfw
        self.status = "queued"
        self.received = 0
        self.total = size_of(file)
        self.error = ""
        self.saved = ""
        self.canceled = threading.Event()
        self.ended = threading.Event()

    def shown(self):
        return {
            "id": self.id,
            "kind": self.kind,
            "file": self.file["id"],
            "name": self.model.get("name") or "",
            "version": self.version.get("name") or "",
            "status": self.status,
            "received": self.received,
            "total": self.total,
            "error": self.error,
            "saved": self.saved,
        }

    def run(self):
        root = self.civitai.root(self.kind)
        if not root.is_dir():
            raise ApiError(500, f"There is no folder at {root}")
        names = names_for(self.model, self.version)
        # Forge knows a LoRA by its name alone, so no two in any folder may share one.
        library = Library(root)
        stem = next((name for name in names if not library.has_name(name)), None)
        if stem is None:
            raise ApiError(409, "There are already files with this name")
        if shutil.disk_usage(root).free < self.total + SPARE:
            raise ApiError(507, "There is not enough space on the disk")

        folder = root / names[0]
        made = not folder.exists()
        folder.mkdir(exist_ok=True)
        target = folder / (stem + Path(self.file["name"]).suffix.lower())
        # Forge does not take this for a model until it has its real name.
        part = target.with_name(target.name + ".part")
        try:
            self.fetch(part)
            # These go first, so that all is there once the model is.
            self.save_preview(target)
            self.save_details(target)
            if target.exists():
                raise ApiError(409, f"{target.name} is already there")
            os.replace(part, target)
            self.saved = target.relative_to(root.parent).as_posix()
        finally:
            part.unlink(missing_ok=True)
            if made:
                try:
                    folder.rmdir()
                except OSError:
                    pass  # Not empty, as it should be.
            self.ended.set()

    def fetch(self, part):
        """Downloads the file, going on from where it was if the connection drops."""
        url = f"{SITE}/api/download/models/{self.version['id']}?fileId={self.file['id']}"
        digest = hashlib.sha256()
        failures = 0
        with part.open("wb") as output:
            while True:
                before = self.received
                try:
                    for data in self.read(url):
                        if data is None:
                            # The host began again from the start.
                            output.seek(0)
                            output.truncate()
                            digest = hashlib.sha256()
                            self.received = before = 0
                            continue
                        output.write(data)
                        digest.update(data)
                        self.received += len(data)
                    break
                except Dropped as error:
                    failures = 1 if self.received > before else failures + 1
                    if failures > 5:
                        raise ApiError(502, f"The connection was lost: {error}") from None
                    if self.canceled.wait(2**failures):
                        raise Canceled from None
        expected = (self.file.get("hashes") or {}).get("SHA256")
        if expected and expected.lower() != digest.hexdigest():
            raise ApiError(502, "The file arrived damaged. Try it again.")

    def read(self, url):
        """Yields the rest of the file, or first None if it is all of it again."""
        start = self.received
        try:
            with connect(url, self.civitai.key(), start) as answer:
                if answer.headers.get_content_type() == "text/html":
                    raise ApiError(502, "Civitai sent a page in place of the file")
                if start and answer.status != 206:
                    start = 0
                    yield None
                length = answer.headers.get("Content-Length")
                if length:
                    self.total = start + int(length)
                while True:
                    if self.canceled.is_set():
                        raise Canceled
                    data = answer.read(128 * 1024)
                    if not data:
                        break
                    yield data
            if self.received < self.total:
                raise Dropped("it ended early")
        except urllib.error.HTTPError as error:
            if error.code == 416 or error.code == 429 or error.code >= 500:
                raise Dropped(f"error {error.code}") from None
            if error.code == 401:
                raise ApiError(401, f"Civitai did not accept the API key in {self.civitai.key_file.name}") from None
            raise ApiError(502, reason(error) or f"Civitai answered with error {error.code}") from None
        except (OSError, http.client.HTTPException) as error:
            raise Dropped(str(error) or type(error).__name__) from None

    def save_preview(self, target):
        """The first picture, at full size, with the prompt that may be inside. A
        model is worth having without one, so this does not fail."""
        found = pictures(self.version, self.nsfw)
        if not found:
            return
        url = still(found[0], "original=true")
        extension = Path(urlsplit(url).path).suffix.lower()
        if extension not in (".png", ".jpg", ".jpeg", ".webp", ".gif"):
            extension = ".jpeg"
        try:
            with connect(url) as answer:
                data = answer.read()
            target.with_suffix(extension).write_bytes(data)
        except (OSError, http.client.HTTPException):
            pass

    def save_details(self, target):
        """What Forge shows when a card is edited."""
        file = target.with_suffix(".json")
        if file.exists():
            return
        words = [word.strip().strip(",").strip() for word in self.version.get("trainedWords") or []]
        file.write_text(json.dumps({
            "description": "",
            "sd version": self.version.get("baseModel") or "Unknown",
            "activation text": ", ".join(word for word in words if word),
            "preferred weight": 0,
            "negative text": "",
            "notes": "",
        }, indent=4), encoding="utf-8")
