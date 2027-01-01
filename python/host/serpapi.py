"""Stand-in for the `serpapi` client: Client(api_key).search(params)."""
import requests


class Client:
    def __init__(self, *, api_key, timeout=20):
        self._api_key = api_key
        self._timeout = timeout

    def search(self, params):
        response = requests.get(
            "https://serpapi.com/search.json",
            params={**params, "api_key": self._api_key},
            timeout=self._timeout,
        )
        response.raise_for_status()
        return response.json()
