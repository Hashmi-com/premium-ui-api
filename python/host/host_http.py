"""Blocking HTTP for Python, carried out by Node (see server/http-bridge.ts)."""
import _host


class HostHTTPError(Exception):
    pass


def fetch(url, timeout=15):
    result = _host.fetchSync(url, timeout * 1000)
    # A property JavaScript never set raises AttributeError here instead of being None.
    error = getattr(result, "error", None)
    if error:
        raise HostHTTPError(error)
    return result.status, result.url, result.body.to_bytes()
