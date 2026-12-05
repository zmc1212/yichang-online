"""Launch the installed Chrome used for the street, walking and vehicle checks."""

import os
from pathlib import Path


def launch_chrome(playwright):
    args = ["--use-angle=d3d11", "--enable-webgl"]
    if os.environ.get("GITHUB_ACTIONS") == "true":
        args = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--enable-webgl"]
    executable = os.environ.get("CHROME_PATH")
    program_files = os.environ.get("ProgramFiles")
    if not executable and os.name == "nt" and program_files:
        system_chrome = Path(program_files) / "Google/Chrome/Application/chrome.exe"
        if system_chrome.is_file():
            executable = str(system_chrome)
    return playwright.chromium.launch(channel="chrome", executable_path=executable, args=args)
