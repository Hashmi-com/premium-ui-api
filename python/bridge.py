"""Runs Functions.py exactly as the command line does and returns JSON.

Functions.py is never edited. This file sets sys.argv, calls main(), reads what it
printed, and splits that line into fields an API client can use.
"""
import contextlib
import importlib
import io
import json
import re
import sys
import warnings
import zipfile

# urllib3 warns about optional SOCKS proxies, which are never used here.
warnings.filterwarnings("ignore", message="SOCKS support")

SITE_PACKAGES = "/lib/site-packages-vendored"


class _LazyTrafilatura:
    """trafilatura is only needed for web questions, so sums and weather skip its load."""

    def __getattr__(self, name):
        if name.startswith("__"):
            raise AttributeError(name)
        return getattr(_load_trafilatura(), name)


def _load_trafilatura():
    with zipfile.ZipFile("/app/site-packages.zip") as archive:
        archive.extractall(SITE_PACKAGES)
    # Last on the path, so the stand-ins in /app/host keep priority.
    sys.path.append(SITE_PACKAGES)
    importlib.invalidate_caches()
    sys.modules.pop("trafilatura", None)
    real = importlib.import_module("trafilatura")
    from host_http import fetch
    from trafilatura.utils import decode_file

    def fetch_url(url, *_args, **_kwargs):
        status, _final_url, body = fetch(url, 15)
        return decode_file(body) if status == 200 and body else None

    real.fetch_url = fetch_url
    Functions.trafilatura = real
    return real


sys.modules["trafilatura"] = _LazyTrafilatura()

import Functions  # noqa: E402
import geocoder  # noqa: E402

WEATHER = re.compile(r"\b(weather|temperature|forecast)\b", re.I)
WEATHER_ANSWER = re.compile(
    r"^The weather in (?P<city>.+?) is (?P<conditions>.+), "
    r"with a temperature of (?P<temp>-?[\d.]+(?:e[+-]?\d+)?)°F\.$"
)


def _kind(question):
    # Same order as main().
    if Functions.is_math_question(question):
        return "math"
    return "weather" if WEATHER.search(question) else "search"


def ask(question, place_json="null"):
    geocoder.set_visitor(json.loads(place_json))
    sys.argv = ["Functions.py", question]
    printed = io.StringIO()
    with contextlib.redirect_stdout(printed):
        Functions.main()
    line = printed.getvalue().strip().removeprefix("Final answer: ")

    kind = _kind(question)
    source = None
    if kind == "search":
        text, marker, url = line.rpartition(" Source: ")
        if marker:
            line, source = text, url
    detail = None
    answered = False
    if kind == "math":
        match = re.fullmatch(r"The result is (.+)\.", line)
        answered = bool(match)
        detail = {"result": match[1]} if match else None
    elif kind == "weather":
        match = WEATHER_ANSWER.match(line)
        answered = bool(match)
        if match:
            detail = {
                "city": match["city"],
                "conditions": match["conditions"],
                "temperatureF": float(match["temp"]),
            }
    else:
        answered = source is not None and not line.startswith("I could not ")

    status = "answered" if answered else "unanswered"
    if re.search(r"is unavailable because \w+ is not set\.$", line):
        status = "unavailable"
    return json.dumps(
        {
            "question": question,
            "kind": kind,
            "status": status,
            "answer": line,
            "source": source,
            "detail": detail,
        },
        ensure_ascii=False,
    )
