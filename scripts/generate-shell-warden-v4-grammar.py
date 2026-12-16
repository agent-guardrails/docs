#!/usr/bin/env python3
"""Generate or check the v4 structural snapshot from an explicit checker source."""
import argparse
import sys
from pathlib import Path

from shell_warden_config_grammar import GrammarError, declaration_diff, normalize_grammar, parse_snapshot

SNAPSHOT_HEADER = "# shell-warden config v4 structural grammar snapshot"
DEFAULT_SNAPSHOT = Path(__file__).resolve().parents[1] / "schemas/shell-warden.config.v4.grammar.snapshot"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--grammar-file", type=Path, required=True)
    parser.add_argument("--snapshot", type=Path, default=DEFAULT_SNAPSHOT)
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()

    try:
        actual = normalize_grammar(args.grammar_file.read_text(encoding="utf-8"), SNAPSHOT_HEADER)
        if args.check:
            expected = args.snapshot.read_bytes().decode("utf-8")
            changes = declaration_diff(parse_snapshot(expected, SNAPSHOT_HEADER), parse_snapshot(actual, SNAPSHOT_HEADER))
        else:
            args.snapshot.write_bytes(actual.encode("utf-8"))
    except (GrammarError, OSError, UnicodeError) as error:
        print(f"shell-warden config v4 grammar check failed: {error}", file=sys.stderr)
        return 2

    if args.check and actual != expected:
        print(f"shell-warden config v4 grammar drift: {args.grammar_file}", file=sys.stderr)
        print("\n".join(changes or ["snapshot formatting differs"]), file=sys.stderr)
        return 1

    print(f"{'Verified' if args.check else 'Generated'} v4 structural grammar snapshot")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
