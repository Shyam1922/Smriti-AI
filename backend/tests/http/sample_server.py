"""Runs the routes on port 8000 with stand-in services, to try them from the browser.

From the repository root: python -m backend.tests.http.sample_server
Then, in the frontend folder: npm run dev:backend
"""
from datetime import UTC, datetime

import uvicorn

from backend.app.main import create_app
from backend.tests.http.sample_services import SampleServices

if __name__ == "__main__":
    services = SampleServices(lambda: datetime.now(UTC))
    app = create_app(services.connect, ["http://localhost:5173"])
    uvicorn.run(app, host="127.0.0.1", port=8000, server_header=False)
