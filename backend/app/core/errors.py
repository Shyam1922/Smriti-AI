"""The one error that services raise and the web routes turn into an approved reply."""


class ServiceError(Exception):
    """Carries a code from contracts/api-contract.md, and never private text."""

    def __init__(self, code: str, retry_after: int | None = None):
        super().__init__(code)
        self.code = code
        self.retry_after = retry_after
