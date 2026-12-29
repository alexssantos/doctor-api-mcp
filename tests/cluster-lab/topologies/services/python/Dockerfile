FROM python:3.14-alpine
COPY instrumentation/python /telemetry
RUN pip install --no-cache-dir --root-user-action=ignore /telemetry uvicorn
WORKDIR /app
COPY tests/cluster-lab/topologies/services/python/app.py ./
USER 1654
CMD ["sh", "-c", "exec uvicorn app:app --host 0.0.0.0 --port $PORT --no-access-log"]
