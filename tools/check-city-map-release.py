"""Verify the currently selected city map using the game's regular inputs."""

import argparse
import os
from urllib.parse import urljoin

from playwright.sync_api import sync_playwright
from qa_browser import launch_chrome


def check(url, region, touch):
    river = region == "riverfront"
    name = "river" if river else "erma"
    area = "river" if river else "street"
    cloud = os.environ.get("GITHUB_ACTIONS") == "true"
    # Software rendering can stretch the frame-budgeted street asset uploads.
    near_timeout = 480000 if cloud and not river else 240000
    with sync_playwright() as playwright:
        browser = launch_chrome(playwright)
        page = browser.new_page(
            viewport={"width": 844, "height": 390} if touch else {"width": 1024, "height": 576},
            has_touch=touch, is_mobile=touch,
            device_scale_factor=0.4 if cloud else 1,
        )
        page.set_default_timeout(120000)
        errors = []
        loaded = []
        warnings = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("console", lambda message: (
            errors.append(message.text) if message.type == "error" else
            warnings.append(message.text) if message.type == "warning" else None
        ))
        page.on("response", lambda response: (
            errors.append(f"{response.status} {response.url}") if response.status >= 400 else
            loaded.append(response.url) if f"/assets/regions/{name}/" in response.url else None
        ))
        page.goto(urljoin(url, "?view=river") if river else url, wait_until="domcontentloaded")
        try:
            page.locator("#loading").wait_for(state="hidden")
            page.wait_for_function(
                "area => !!document.querySelector(`#scene[data-area='${area}'][data-near='true']`)",
                arg=area, polling=300, timeout=near_timeout,
            )
        except Exception:
            progress = page.evaluate("""() => ({
                canvas: {...document.querySelector('#scene')?.dataset},
                details: performance.getEntriesByType('mark').map(mark => mark.name)
                    .filter(name => name.includes('ready')).slice(-12),
                blocks: performance.getEntriesByType('resource').map(entry => entry.name)
                    .filter(name => name.includes('/blocks/')).map(name => name.split('/').pop()).slice(-12),
            })""")
            print("Map readiness:", progress, "errors:", errors[-10:],
                  "warnings:", warnings[-10:], flush=True)
            raise
        if river:
            page.locator('#scene[data-riverfront="original"][data-night="1.000"]').wait_for(timeout=240000)
            assert any(url.endswith("/original.js") for url in loaded), loaded
        else:
            assert any(url.endswith("/region.json") for url in loaded), loaded
            assert any(url.endswith(".glb") for url in loaded), loaded

        canvas = page.locator("#scene")
        page.evaluate("window.initialCanvas = document.querySelector('#scene')")

        def tap(selector):
            box = page.locator(selector).bounding_box()
            assert box, selector
            x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
            (page.touchscreen.tap if touch else page.mouse.click)(x, y)

        start = canvas.evaluate("canvas => [Number(canvas.dataset.x), Number(canvas.dataset.z)]")
        if touch:
            cdp = page.context.new_cdp_session(page)
            box = page.locator("[data-move=KeyW]").bounding_box()
            cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [
                {"x": box["x"] + box["width"] / 2, "y": box["y"] + box["height"] / 2},
            ]})
        else:
            canvas.focus()
            page.keyboard.down("KeyW")
        try:
            page.wait_for_function(
                "([x,z]) => Math.hypot(initialCanvas.dataset.x-x, initialCanvas.dataset.z-z) >= 0.22",
                arg=start, polling=300,
            )
        finally:
            if touch:
                cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            else:
                page.keyboard.up("KeyW")
        if not river:
            distance = float(canvas.get_attribute("data-distance"))
            tap("#guide")
            page.wait_for_function("distance => Number(initialCanvas.dataset.distance) >= distance+1.5",
                                   arg=distance, polling=300)
            tap("#guide")
        original_view = canvas.get_attribute("data-view")
        tap("#view")
        page.wait_for_function("view => initialCanvas.dataset.view !== view", arg=original_view, polling=300)
        page.wait_for_load_state("networkidle")
        assert len(page.frames) == 1 and page.evaluate("initialCanvas === document.querySelector('#scene')")
        assert canvas.get_attribute("data-area") == area
        assert not errors, errors
        print(f"{region} {'touch' if touch else 'desktop'}: streamed map, shared view control and real walking passed", flush=True)
        browser.close()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", required=True)
    parser.add_argument("--region", choices=("erma", "riverfront"), required=True)
    parser.add_argument("--touch", action="store_true")
    args = parser.parse_args()
    check(args.url, args.region, args.touch)
