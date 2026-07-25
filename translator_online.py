from __future__ import annotations

import sys
from pathlib import Path


CURRENT_DIR = Path(__file__).resolve().parent
PARENT_DIR = CURRENT_DIR.parent

for path in (CURRENT_DIR, PARENT_DIR):
    resolved = str(path)
    if resolved not in sys.path:
        sys.path.insert(0, resolved)

from online_translator.app import run


if __name__ == "__main__":
    try:
        run()
    except KeyboardInterrupt:
        print("\nProgram stopped")
    except Exception as exc:
        print(f"Error: {exc}")
