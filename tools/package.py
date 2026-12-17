"""Build a manual installation ZIP, excluding local state and development files."""

import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
COMPONENT = ROOT / "custom_components" / "satisfactory"


def build():
    manifest = json.loads((COMPONENT / "manifest.json").read_text(encoding="utf-8"))
    version = manifest["version"]
    output = ROOT / "dist" / f"hass-satisfactory-{version}.zip"
    output.parent.mkdir(exist_ok=True)
    with ZipFile(output, "w", compression=ZIP_DEFLATED) as bundle:
        for file in sorted(COMPONENT.rglob("*")):
            if file.is_file() and file.suffix in {".py", ".js", ".json", ".yaml"}:
                bundle.write(file, file.relative_to(ROOT).as_posix())
        for icon in ("icon.png", "icon@2x.png"):
            file = COMPONENT / "brand" / icon
            bundle.write(file, file.relative_to(ROOT).as_posix())
        bundle.write(ROOT / "LICENSE", "custom_components/satisfactory/LICENSE")
    with ZipFile(output) as bundle:
        if bundle.testzip() is not None:
            raise ValueError("Archive verification failed")
        print(f"Verified {len(bundle.namelist())} entries in {output}")


if __name__ == "__main__":
    build()
