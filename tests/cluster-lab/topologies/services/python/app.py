import logging
import os

import httpx
from doctor_telemetry import setup
from fastapi import FastAPI, HTTPException

service, resource = os.environ["OTEL_SERVICE_NAME"], os.environ["RESOURCE"]
calls = [url for url in os.environ.get("CALLS", "").split(",") if url]
fail_every = int(os.environ.get("FAIL_EVERY", 0))
requests = 0

app = FastAPI(title=service)
setup(app)
client = httpx.AsyncClient(timeout=10)


@app.get(f"/api/{resource}/{{id}}", summary=f"Get {resource}")
async def read(id: str) -> dict:
    global requests
    requests += 1
    if fail_every and requests % fail_every == 0:
        logging.error("%s storage failed", resource)
        raise HTTPException(500, "storage failed")
    results = []
    for url in calls:
        reply = await client.get(f"{url}/{id}")
        if reply.is_error:
            logging.error("downstream call failed: %s returned HTTP %s", url, reply.status_code)
            raise HTTPException(502, "downstream call failed")
        results.append(reply.json())
    return {"service": service, "stack": "python", "id": id, "calls": results}
