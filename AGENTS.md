# Final Answer: notes for agents

A single page plus one API endpoint, wrapped around the owner's Python script.

## Layout

- `python/Functions.py`: the owner's script. **Do not edit it unless asked.** They want it kept as it is.
- `python/bridge.py`: sets `sys.argv`, runs `Functions.main()`, captures stdout and splits it into JSON fields. It depends on the script's wording, so update both together.
- `python/host/`: small stand-ins for `requests`, `serpapi`, `geocoder` and `dotenv`, covering only what the script uses. A new call in the script may need support here.
- `python/site-packages.zip`: the real `trafilatura` and its dependencies. Versions are in `VENDORED.txt`.
- `server/python.ts`: starts Pyodide once per function instance and calls the bridge.
- `server/http-bridge.ts`: blocking HTTP for Python. A worker thread fetches while the main thread waits with `Atomics.wait`.
- `netlify/functions/ask.mts`: `/api/ask`, covering validation, rate limit, keys and visitor location.
- `public/`: the interface, in plain HTML, CSS and JavaScript.

## Decisions that aren't obvious

- Netlify Functions don't run Python natively, so it runs in Pyodide. This keeps the script as the single source of truth instead of porting it.
- `pyodide` is pinned to an exact version. The `lxml` and `regex` wheels in the zip are built for that release, so upgrade them together, using the file names in its `pyodide-lock.json`.
- `trafilatura` is unpacked on the first web question, so sums and weather start faster.
- `geocoder.ip("me")` returns the visitor's location from Netlify. The real library would find the data centre.
- Files read at run time must be listed under `included_files` in `netlify.toml`.
- Log only the last line of a Python error. The full stack includes Pyodide's minified source.
- `guessKind` in `public/app.js` repeats the script's rules to pick a scene before the reply arrives. Keep them in step.
- `?q=` in the page address asks that question, so answers can be linked and Back works.

## Interface conventions

- Each kind of question has its own scene: graphite for sums, sky for weather, and white paper with a yellow marker for web answers. Yellow is reserved for the marked sentence.
- San Francisco on Apple devices, self-hosted Geist elsewhere.
- Build elements with `el()`, which inserts text as text. Never use `innerHTML` with page content.
- Support light, dark and reduced motion.
