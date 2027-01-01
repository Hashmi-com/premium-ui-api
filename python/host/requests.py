"""Stand-in for `requests`: the parts Functions.py uses, over the host's HTTP."""
import json as _json
from urllib.parse import urlencode

from host_http import HostHTTPError, fetch


class RequestException(IOError):
    pass


class HTTPError(RequestException):
    pass


class Response:
    def __init__(self, status_code, url, content):
        self.status_code = status_code
        self.url = url
        self.content = content
        self.ok = status_code < 400

    @property
    def text(self):
        return self.content.decode("utf-8", "replace")

    def json(self):
        try:
            return _json.loads(self.content)
        except ValueError as error:
            raise RequestException("The response was not valid JSON.") from error

    def raise_for_status(self):
        # The URL can carry an API key, so it stays out of the message.
        if not self.ok:
            raise HTTPError(f"HTTP {self.status_code}")


def get(url, params=None, timeout=15, **_ignored):
    if params:
        url += ("&" if "?" in url else "?") + urlencode(params)
    try:
        status, final_url, content = fetch(url, timeout)
    except HostHTTPError as error:
        raise RequestException(str(error)) from None
    return Response(status, final_url, content)
