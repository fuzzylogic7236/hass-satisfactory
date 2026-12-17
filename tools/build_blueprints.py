"""Package the optional automation blueprints for extraction into an HA config."""

from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ROOT = Path(__file__).resolve().parents[1]
BLUEPRINTS = ROOT / "blueprints"


def build():
    output = ROOT / "dist" / "satisfactory-automations.zip"
    output.parent.mkdir(exist_ok=True)
    sources = sorted((BLUEPRINTS / "automation" / "satisfactory").glob("*.yaml"))
    if not sources:
        raise ValueError("No automation blueprints found")
    with ZipFile(output, "w", compression=ZIP_DEFLATED) as archive:
        archive.write(BLUEPRINTS / "README.md", "blueprints/satisfactory-guide.md")
        for path in sources:
            archive.write(path, path.relative_to(ROOT).as_posix())
    with ZipFile(output) as archive:
        if archive.testzip() is not None:
            raise ValueError("Archive verification failed")
    print(f"Verified {len(sources)} blueprints in {output}")


if __name__ == "__main__":
    build()
