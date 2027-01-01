"""Keys come from the site's environment variables, so there is no .env to read."""


def load_dotenv(*_args, **_kwargs):
    return False
