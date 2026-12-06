"""Publish a verified Pages artifact and confirm the public version manifest."""

from hashlib import sha256
import json
import os
from pathlib import Path
import sys
from time import monotonic, sleep
from urllib.error import URLError
from urllib.request import Request, urlopen


def request(url, token=None, payload=None):
    headers = {"Accept": "application/json", "Cache-Control": "no-cache"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    if payload is not None:
        headers["Content-Type"] = "application/json"
    data = None if payload is None else json.dumps(payload).encode()
    with urlopen(Request(url, data=data, headers=headers), timeout=20) as response:
        return json.load(response)


def publish(manifest, artifact_id):
    expected = json.loads(manifest.read_text(encoding="utf-8"))
    repo = os.environ["GITHUB_REPOSITORY"]
    attempt = (repo, os.environ["GITHUB_RUN_ID"], os.environ["GITHUB_RUN_ATTEMPT"], expected["release"])
    version = sha256("/".join(attempt).encode()).hexdigest()[:40]
    endpoint = f"{os.environ['GITHUB_API_URL']}/repos/{repo}/pages/deployments"
    credential = os.environ["GH_TOKEN"]
    identity = request(os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"], os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"])
    deployment = request(endpoint, credential, {
        "artifact_id": artifact_id, "pages_build_version": version, "oidc_token": identity["value"],
    })
    deployment_id = deployment["id"]
    print(f"Pages deployment {deployment_id} · release {expected['release']}", flush=True)

    deadline = monotonic() + 420
    while monotonic() < deadline:
        status = request(f"{endpoint}/{deployment_id}", credential)["status"]
        if status == "succeed":
            break
        if status in {"deployment_failed", "deployment_perms_error", "deployment_content_failed",
                      "deployment_cancelled", "deployment_lost"}:
            raise RuntimeError(f"GitHub Pages deployment {deployment_id}: {status}")
        sleep(4)
    else:
        raise TimeoutError(f"GitHub Pages deployment {deployment_id} did not finish")

    page_url = deployment["page_url"].rstrip("/") + "/"
    deadline = monotonic() + 180
    while monotonic() < deadline:
        try:
            if request(page_url + "current.json") == expected:
                print(f"Public version confirmed · {expected['release']}", flush=True)
                with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
                    print(f"page_url={page_url}", file=output)
                return
        except (URLError, TimeoutError, ValueError):
            pass
        sleep(5)
    raise TimeoutError(f"The public manifest did not switch to {expected['release']}")


if __name__ == "__main__":
    publish(Path(sys.argv[1]), int(sys.argv[2]))
