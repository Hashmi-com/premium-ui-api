"""Stand-in for `geocoder`.

On a laptop, geocoder.ip("me") finds the person asking. In a data centre it would
find the data centre, so this returns the visitor's location for the request.
"""


class _Location:
    def __init__(self, city="", state="", country=""):
        self.city = city
        self.state = state
        self.country = country


_visitor = _Location()


def set_visitor(place):
    global _visitor
    place = place or {}
    _visitor = _Location(*(place.get(k) or "" for k in ("city", "state", "country")))


def ip(_address):
    return _visitor
