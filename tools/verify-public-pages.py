"""Confirm that the production URL serves the verified version manifest."""

import json
import os
from pathlib import Path
import sys
from time import monotonic, sleep
from urllib.error import URLError
from urllib.request import Request, urlopen


expected = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
page_url = os.environ["PAGE_URL"].rstrip("/") + "/"
target = Request(page_url + "current.json", headers={"Cache-Control": "no-cache"})
deadline = monotonic() + 180
while monotonic() < deadline:
    try:
        with urlopen(target, timeout=20) as response:
            if json.load(response) == expected:
                print(f"Public version confirmed · {expected['release']}", flush=True)
                break
    except (URLError, TimeoutError, ValueError):
        pass
    sleep(5)
else:
    raise TimeoutError(f"The public manifest did not switch to {expected['release']}")
