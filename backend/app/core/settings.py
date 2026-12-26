"""Load backend credentials only when an authorized caller needs them."""
import os

from pydantic import SecretStr


class ConfigurationError(RuntimeError):
    """Configuration is missing or unusable. Do not include input values."""


def load_sarvam_api_key() -> SecretStr:
    """Return a masked key for the adapter without caching or reading dotenv files."""
    value = os.environ.get("SARVAM_API_KEY")
    # Reject unsafe HTTP header characters and accidental whitespace before dispatch.
    if not value or not all("!" <= char <= "~" for char in value):
        raise ConfigurationError("SARVAM_API_KEY is missing or invalid")
    return SecretStr(value)
