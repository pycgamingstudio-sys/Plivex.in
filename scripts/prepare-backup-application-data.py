"""Remove managed rows already covered by the dedicated backup dumps."""

import re
import sys
from pathlib import Path

IDENTIFIER = r'(?:"(?:[^"]|"")+"|[a-zA-Z_][a-zA-Z_0-9$]*)'
COPY = re.compile(rf'^(?:COPY) ({IDENTIFIER})\.({IDENTIFIER}) .* FROM stdin;\s*$')
SETVAL = re.compile(rf"^SELECT pg_catalog\.setval\('({IDENTIFIER})\.({IDENTIFIER})',")
MANAGED_SCHEMAS = {"auth", "storage"}


def statements(source):
    """Read pg_dump statements without interpreting lines inside COPY data."""
    in_copy = False
    for line in source:
        kind = None
        target = None
        if not in_copy:
            copy = COPY.match(line)
            sequence = SETVAL.match(line)
            if copy:
                kind = "table"
                target = copy.groups()
                in_copy = True
            elif sequence:
                kind = "sequence"
                target = sequence.groups()
        elif line.rstrip("\r\n") == r"\.":
            in_copy = False
        if target:
            target = tuple(name.removeprefix('"').removesuffix('"') for name in target)
        yield line, kind, target, in_copy
    if in_copy:
        raise ValueError("An archive COPY section has no terminator.")


def prepare(app, auth, storage, output):
    managed = set()
    for dump in (auth, storage):
        with dump.open() as source:
            managed.update((kind, target) for _, kind, target, _ in statements(source) if target)
    with app.open() as source, output.open("w") as destination:
        skip = False
        for line, kind, target, in_copy in statements(source):
            if target and target[0] in MANAGED_SCHEMAS:
                if (kind, target) not in managed:
                    raise ValueError("A managed object in the application dump is absent from its dedicated dump.")
                skip = True
            if not skip:
                destination.write(line)
            if not in_copy:
                skip = False


if __name__ == "__main__":
    try:
        prepare(*(Path(argument) for argument in sys.argv[1:]))
    except (OSError, ValueError) as error:
        sys.exit(f"Could not prepare disjoint backup data: {error}")
