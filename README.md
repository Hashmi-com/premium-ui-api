# Final Answer

Ask one question and get one answer. Sums are worked out, weather is looked up, and anything else comes back as a single sentence from the web with its source.

The answers come from `python/Functions.py`, which runs unmodified behind a JSON API.

## API

`GET /api/ask?q=18.5 × 24` or `POST /api/ask` with `{"question": "18.5 × 24"}`

```json
{
  "question": "18.5 × 24",
  "kind": "math",
  "status": "answered",
  "answer": "The result is 444.",
  "source": null,
  "detail": { "result": "444" }
}
```

| Code | Meaning |
| --- | --- |
| 200 | `status` is `answered`, or `unanswered` when nothing could be confirmed |
| 400 | The question is missing or longer than 300 characters |
| 429 | More than 30 questions in a minute from one address |
| 500 | The script failed |
| 503 | `status` is `unavailable`: the key for that service isn't set |

The browser API allows cross-origin calls from `https://hashmi-com.github.io`. Other browser origins are not allowed. The Netlify deployment itself must be publicly accessible for GitHub Pages visitors to reach it.

## Environment variables

| Name | Used for |
| --- | --- |
| `SERPAPI_KEY` | Web questions |
| `OPENWEATHERMAP_API_KEY` | Weather |

Sums work without either.

## Technology

- HTML, CSS and JavaScript in `public/`, with no framework
- A Netlify Function for the API
- [Pyodide](https://pyodide.org), which is CPython compiled to WebAssembly, to run the Python

## Run locally

```bash
npm install
netlify dev
```
