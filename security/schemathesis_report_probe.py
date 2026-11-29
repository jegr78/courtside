import http.server
import json
import os
import subprocess
import sys
import threading

SPEC = {"openapi": "3.0.3", "info": {"title": "probe", "version": "1"}, "paths": {"/api/source": {"get": {
    "operationId": "getSourceOffer",
    "responses": {"200": {"description": "source", "content": {"application/json": {"schema": {
        "type": "object", "required": ["sourceUrl"], "additionalProperties": False,
        "properties": {"sourceUrl": {"type": "string"}}}}}}}}}}}


class Answer(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps(SPEC if self.path.startswith("/openapi") else {"sourceUrl": 1}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *arguments):
        pass


server = http.server.HTTPServer(("127.0.0.1", 8099), Answer)
threading.Thread(target=server.serve_forever, daemon=True).start()
subprocess.run(["st", "run", "http://127.0.0.1:8099/openapi.json", "--checks", "response_schema_conformance",
                "--phases", "fuzzing", "--mode", "positive", "--max-examples", "3", "--seed", "1", "--report", "ndjson", "--report-dir", "/tmp/probe", "--no-color"],
               stdout=subprocess.DEVNULL, check=False)
report = next(name for name in os.listdir("/tmp/probe") if name.endswith(".ndjson"))
sys.stdout.write(open(os.path.join("/tmp/probe", report), encoding="utf-8").read())
