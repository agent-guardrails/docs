#!/usr/bin/env python3
"""Generate or check the v4 structural snapshot from an explicit checker source."""
import argparse
from pathlib import Path
from shell_warden_config_v2_drift import normalize_grammar, V4_SNAPSHOT_HEADER

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--grammar-file", type=Path, required=True)
parser.add_argument("--check", action="store_true")
args = parser.parse_args()
target = Path(__file__).resolve().parents[1] / "schemas/shell-warden.config.v4.grammar.snapshot"
text = normalize_grammar(args.grammar_file.read_text(), V4_SNAPSHOT_HEADER)
if args.check:
    if target.read_text() != text:
        raise SystemExit("v4 structural grammar differs from the canonical snapshot")
else:
    target.write_text(text)
print(f"{'Verified' if args.check else 'Generated'} v4 structural grammar snapshot")
