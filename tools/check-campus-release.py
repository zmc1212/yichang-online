"""Exercise a campus-only update through the public game's existing controls."""

import argparse
import os

from playwright.sync_api import sync_playwright
from playwright.sync_api import expect
from qa_browser import launch_chrome


def check(url, touch):
    with sync_playwright() as playwright:
        browser = launch_chrome(playwright)
        page = browser.new_page(
            viewport={"width": 844, "height": 390} if touch else {"width": 1024, "height": 576},
            has_touch=touch, is_mobile=touch,
            # Keep the same CSS viewport on runners that render WebGL on the CPU.
            device_scale_factor=0.4 if os.environ.get("GITHUB_ACTIONS") == "true" else 1,
        )
        page.set_default_timeout(90000)
        errors, campus_files = [], []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
        page.on("response", lambda r: errors.append(f"{r.status} {r.url}") if r.status >= 400 else None)
        page.on("request", lambda r: campus_files.append(r.url) if "/regions/ctgu/" in r.url else None)

        def tap(selector):
            element = page.locator(selector)
            expect(element).to_be_visible(timeout=90000)
            expect(element).to_be_enabled(timeout=90000)
            element.scroll_into_view_if_needed()
            box = element.bounding_box()
            assert box, selector
            x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
            (page.touchscreen.tap if touch else page.mouse.click)(x, y)

        def ready():
            page.locator("#loading").wait_for(state="hidden", timeout=120000)

        def walk_until(expression, *, arg=None, timeout=90000):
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
                page.wait_for_function(expression, arg=arg, polling=300, timeout=timeout)
            finally:
                if touch:
                    cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
                    cdp.detach()
                else:
                    page.keyboard.up("KeyW")

        canvas = page.locator("#scene")
        campus_button = "[data-quest=ctgu] button"
        quest_state = "() => localStorage.getItem('yichang-online:quest:ctgu')"
        position = "canvas => [canvas.dataset.x, canvas.dataset.z]"
        page.goto(url, wait_until="domcontentloaded")
        ready()
        page.wait_for_load_state("networkidle", timeout=90000)
        assert not campus_files
        street_position = canvas.evaluate(position)
        page.evaluate("window.gameCanvas = document.querySelector('#scene'); window.viewButton = document.querySelector('#view')")
        tap("#quests")
        tap(campus_button)
        assert page.evaluate(quest_state) == "active"
        tap(campus_button)
        page.locator("#scene[data-area=ctgu]").wait_for(timeout=180000)
        assert any(url.endswith("/gate.js") for url in campus_files)
        assert len(page.frames) == 1
        assert page.evaluate("gameCanvas === document.querySelector('#scene') && viewButton === document.querySelector('#view')")
        assert page.locator("#route-label").inner_text() == "三峡大学 · 校园漫游"
        assert page.evaluate(quest_state) == "active"
        print("Campus rendered with the existing game canvas and controls.", flush=True)

        initial_view = canvas.get_attribute("data-view")
        tap("#view")
        page.wait_for_function("view => gameCanvas.dataset.view !== view", arg=initial_view, timeout=45000)
        tap("#view")
        page.wait_for_function("view => gameCanvas.dataset.view === view", arg=initial_view, timeout=45000)
        try:
            walk_until(
                "localStorage.getItem('yichang-online:quest:ctgu') === 'complete'",
                timeout=240000,
            )
        except Exception:
            print(canvas.evaluate("canvas => ({...canvas.dataset})"), flush=True)
            raise

        tap("#quests")
        expect(page.locator("#campus-landmarks button[type=submit]")).to_be_enabled(timeout=90000)
        page.locator("#campus-destination").select_option("gym-court")
        submit = page.locator("#campus-landmarks button[type=submit]")
        (submit.tap if touch else submit.click)()
        expect(page.locator("#area")).to_contain_text("大学生体育馆", timeout=180000)
        page.locator("#scene[data-near=true]").wait_for(timeout=180000)
        walk_until(
            "([x,z]) => Math.hypot(gameCanvas.dataset.x-x, gameCanvas.dataset.z-z) >= .8",
            arg=canvas.evaluate(position), timeout=35000,
        )
        assert not errors, errors
        assert page.evaluate("gameCanvas === document.querySelector('#scene') && viewButton === document.querySelector('#view')")
        print("Gym court: shared movement advanced, returning to the saved street position.", flush=True)

        tap("#home-guide")
        page.locator("#scene[data-area=street]").wait_for(timeout=90000)
        assert canvas.evaluate(position) == street_position
        page.wait_for_load_state("networkidle", timeout=90000)
        page.reload(wait_until="domcontentloaded")
        ready()
        page.wait_for_load_state("networkidle", timeout=90000)
        assert page.evaluate(quest_state) == "complete"
        assert not errors, errors
        print(("Touch" if touch else "Desktop") + ": campus entry, shared controls, walk, return, and persistence passed", flush=True)
        browser.close()


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--url", required=True)
    cli.add_argument("--touch", action="store_true")
    args = cli.parse_args()
    check(args.url, args.touch)
