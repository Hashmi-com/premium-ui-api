import ast
import html
import operator
import os
import re
import sys
import geocoder
import requests
import serpapi
import trafilatura
from dotenv import load_dotenv

load_dotenv()
SERPAPI_KEY = os.getenv("SERPAPI_KEY")
OPENWEATHERMAP_API_KEY = os.getenv("OPENWEATHERMAP_API_KEY")
OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
    ast.USub: operator.neg,
    ast.UAdd: operator.pos,
}
STOP_WORDS = {
    "the", "and", "for", "with", "from", "that", "this", "are", "was",
    "were", "has", "have", "what", "which", "who", "when", "where", "how"
}
def remove_ellipsis(text):
    text = html.unescape(text or "")
    text = re.sub(r"\s*(?:\.{2,}|…+)\s*", " ", text)
    return re.sub(r"\s+", " ", text).strip()
def strip_links(text):
    text = html.unescape(text or "")
    text = re.sub(r"<a\b[^>]*>(.*?)</a\s*>", r"\1", text, flags=re.I | re.S)
    text = re.sub(r"\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)", r"\1", text)
    text = re.sub(r"\[([^\]]+)\]\[[^\]]*\]", r"\1", text)
    text = re.sub(r"<https?://[^>]+>", "", text, flags=re.I)
    return re.sub(r"https?://\S+", "", text, flags=re.I)
def clean_text(text):
    text = remove_ellipsis(strip_links(text))
    text = re.sub(
        r"^\s*(?:(?:Published|Updated)\s*:?\s*)?(?:\w+\s+\d{1,2},?\s+\d{4}|\d{4}-\d{2}-\d{2})\s*[-|–—:]?\s*",
        "",
        text,
        flags=re.I,
    )
    return re.sub(r"\s+", " ", text).strip()
def normalize_text(text):
    return re.sub(r"[^a-z0-9]+", " ", strip_links(text or "").lower()).strip()
def useful_tokens(text):
    return [
        word for word in normalize_text(text).split()
        if len(word) > 1 and word not in STOP_WORDS
    ]
def safe_calculate(expression):
    expression = expression.replace("×", "*").replace("X", "*").replace("x", "*")
    try:
        tree = ast.parse(expression, mode="eval")
        def visit(node):
            if isinstance(node, ast.Expression):
                return visit(node.body)
            if isinstance(node, ast.Constant) and isinstance(node.value, (int, float)):
                return node.value
            if isinstance(node, ast.BinOp) and type(node.op) in OPS:
                left = visit(node.left)
                right = visit(node.right)
                if isinstance(node.op, ast.Pow) and abs(right) > 10:
                    raise ValueError("Exponent is too large.")
                return OPS[type(node.op)](left, right)
            if isinstance(node, ast.UnaryOp) and type(node.op) in OPS:
                return OPS[type(node.op)](visit(node.operand))
            raise ValueError("Unsupported math expression.")
        result = visit(tree)
        if isinstance(result, float) and result.is_integer():
            return str(int(result))
        return str(result)
    except Exception:
        return None
def is_math_question(question):
    return bool(
        re.fullmatch(
            r"\s*[-+]?\d+(?:\.\d+)?(?:\s*[+\-*/%xX×]\s*[-+]?\d+(?:\.\d+)?)+\s*[?!.]?\s*",
            question,
        )
    )
def get_ip_location():
    try:
        result = geocoder.ip("me")
        city = (result.city or "").strip()
        state = (result.state or "").strip()
        country = (result.country or "").strip()
        if city and state:
            return f"{city}, {state}"
        if city and country:
            return f"{city}, {country}"
    except Exception:
        pass
    return None
def place_from_question(question):
    match = re.search(r"\bin\s+([^?.,]+)", question, flags=re.I)
    return match.group(1).strip() if match else None
def weather_answer(question):
    if not OPENWEATHERMAP_API_KEY:
        return "Weather lookup is unavailable because OPENWEATHERMAP_API_KEY is not set."
    place = place_from_question(question) or get_ip_location()
    if not place:
        return "I could not determine a location for the weather lookup."
    try:
        response = requests.get(
            "https://api.openweathermap.org/data/2.5/weather",
            params={
                "q": place,
                "appid": OPENWEATHERMAP_API_KEY,
                "units": "imperial",
            },
            timeout=15,
        )
        response.raise_for_status()
        data = response.json()
        city = data.get("name", place)
        description = (data.get("weather") or [{}])[0].get(
            "description", "conditions unavailable"
        )
        temperature = data.get("main", {}).get("temp")
        if temperature is None:
            return f"Weather information for {city} is unavailable."
        return (
            f"The weather in {city} is {description}, "
            f"with a temperature of {temperature:g}°F."
        )
    except requests.RequestException:
        return f"Weather lookup failed for {place}."
def is_promotional(sentence):
    terms = (
        "buy now", "shop now", "limited time", "order today",
        "best in class", "unbeatable", "revolutionary", "click here",
    )
    return any(term in sentence.lower() for term in terms)
def is_complete_sentence(sentence):
    words = re.findall(r"\b[\w'-]+\b", sentence)
    has_verb = re.search(
        r"\b(is|are|was|were|has|have|had|does|do|did|can|will|means|provides|"
        r"supports|includes|contains|creates|uses|offers|costs|starts|became|"
        r"remains|may|might|could|should|increases|affects|causes|gather|"
        r"process|predicts|manipulate|enables|allows|helps|makes|refers|"
        r"describes|defines|represents|simulate|serves|known|called|comprises|"
        r"consists)\b",
        sentence,
        re.I,
    )
    return (
        5 <= len(words) <= 90
        and bool(re.search(r"[.!?]\s*$", sentence))
        and bool(has_verb)
    )
def extract_page(url):
    downloaded = trafilatura.fetch_url(url)
    if not downloaded:
        return ""
    extracted = trafilatura.extract(
        downloaded,
        include_comments=True,
        include_tables=True,
        include_links=True,
        favor_recall=True,
        output_format="txt",
    ) or ""
    full_text = trafilatura.html2txt(downloaded) or ""
    if len(full_text.strip()) > len(extracted.strip()):
        return full_text
    return extracted
def split_page_sentences(page_text):
    sentences = []
    for paragraph in re.split(r"[\r\n]+", page_text or ""):
        paragraph = clean_text(paragraph)
        for item in re.split(r"(?<=[.!?])\s+", paragraph):
            sentence = clean_text(item)
            sentence = re.sub(
                r"^(?:[-•*]\s*)?(?:(?:\d+\s+){1,4})",
                "",
                sentence,
            ).strip()
            sentence = re.sub(r"^(?:[|–—:;]\s*)+", "", sentence).strip()
            if sentence and sentence not in sentences:
                sentences.append(sentence)
    return sentences
def starts_with_snippet_words(sentence, snippet):
    sentence_words = normalize_text(sentence).split()
    snippet_words = normalize_text(remove_ellipsis(snippet)).split()
    if len(snippet_words) < 3:
        return False
    # Search snippets may be truncated; compare their first three words in order.
    count = min(5, len(snippet_words))
    return sentence_words[:count] == snippet_words[:count]
def find_matching_sentence(page_text, snippet, question):
    question_words = set(useful_tokens(question))
    asks_for_number = bool(
        re.search(r"\b(number|how many|what number)\b", question, re.I)
    )
    asks_what_is = bool(re.search(r"\bwhat is\b", question, re.I))
    candidates = []
    for sentence in split_page_sentences(page_text):
        if not is_complete_sentence(sentence) or is_promotional(sentence):
            continue
        if not starts_with_snippet_words(sentence, snippet):
            continue
        sentence_words = set(normalize_text(sentence).split())
        if asks_for_number and not re.search(
            r"\b\d+(?:st|nd|rd|th)?\b|"
            r"\b(first|second|third|fourth|fifth|sixth|seventh|eighth|"
            r"ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|"
            r"fifteenth|sixteenth|seventeenth|eighteenth|nineteenth|"
            r"twentieth|eighty[- ]seventh)\b",
            sentence,
            re.I,
        ):
            continue
        overlap = sum(word in sentence_words for word in question_words)
        if question_words and overlap == 0:
            continue
        definition_bonus = 0
        if asks_what_is and re.search(r"\b(is|are)\s+(a|an|the)\b", sentence, re.I):
            definition_bonus = 1
        candidates.append((overlap, definition_bonus, sentence))
    if not candidates:
        return None
    candidates.sort(key=lambda item: (item[0], item[1]), reverse=True)
    return candidates[0][2]
def make_search_query(question):
    return re.sub(r"\s+", " ", question).strip()
def google_search(question):
    if not SERPAPI_KEY:
        return None, "Search is unavailable because SERPAPI_KEY is not set."
    params = {
        "engine": "google",
        "q": make_search_query(question),
        "hl": "en",
        "num": 10,
    }
    location = place_from_question(question) or get_ip_location()
    if location:
        params["location"] = location
    client = serpapi.Client(api_key=SERPAPI_KEY)
    try:
        results = client.search(params)
    except Exception:
        if "location" not in params:
            return None, "The Google search request failed."
        params.pop("location")
        try:
            results = client.search(params)
        except Exception:
            return None, "The Google search request failed, including the retry without a location."
    organic_results = results.get("organic_results") or []
    if not organic_results:
        return None, "Google returned no organic search results."
    return organic_results[0], None
def search_answer(question):
    first_result, error = google_search(question)
    if error:
        print(f"Final answer: {error}")
        return
    snippet = first_result.get("snippet") or ""
    url = first_result.get("link") or ""
    if not url:
        print("Final answer: I could not retrieve a source URL from the first organic result.")
        return
    try:
        page_text = extract_page(url)
    except Exception:
        print(f"Final answer: I could not extract text from the first result. Source: {url}")
        return
    answer = find_matching_sentence(page_text, snippet, question)
    if answer:
        print(f"Final answer: {clean_text(answer)} Source: {url}")
    else:
        print(
            "Final answer: I could not verify a complete matching answer "
            f"on the first result's page. Source: {url}"
        )
def main():
    question = " ".join(sys.argv[1:]).strip()
    if not question:
        question = input("Ask a question: ").strip()
    if not question:
        print("Final answer: Please enter a question.")
        return
    if is_math_question(question):
        expression = re.sub(r"[?!.]+$", "", question.strip())
        result = safe_calculate(expression)
        if result is None:
            print("Final answer: I could not calculate that expression.")
        else:
            print(f"Final answer: The result is {result}.")
    elif re.search(r"\b(weather|temperature|forecast)\b", question, re.I):
        print(f"Final answer: {weather_answer(question)}")
    else:
        search_answer(question)
if __name__ == "__main__":
    main()
