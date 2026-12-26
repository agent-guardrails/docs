"""Compatibility wrapper for the manually dispatched historical drift check."""

from typing import Final

from scripts import shell_warden_config_grammar as grammar
from scripts.shell_warden_config_grammar import GrammarError as GrammarError

BEGIN_MARKER: Final = "// shell-warden-config-v2-grammar: begin"
END_MARKER: Final = "// shell-warden-config-v2-grammar: end"
SNAPSHOT_HEADER: Final = "# shell-warden config v2 structural grammar snapshot"
V3_SNAPSHOT_HEADER: Final = "# shell-warden config v3 structural grammar snapshot"
V4_SNAPSHOT_HEADER: Final = "# shell-warden config v4 structural grammar snapshot"


def normalize_grammar(source: str, header: str = SNAPSHOT_HEADER) -> str:
    if header not in (SNAPSHOT_HEADER, V3_SNAPSHOT_HEADER, V4_SNAPSHOT_HEADER):
        raise GrammarError("unsupported snapshot header")
    return grammar.normalize_grammar(source, header, begin_marker=BEGIN_MARKER, end_marker=END_MARKER)


def parse_snapshot(snapshot: str) -> dict[str, str]:
    lines = snapshot.splitlines()
    if not lines or lines[0] not in (SNAPSHOT_HEADER, V3_SNAPSHOT_HEADER, V4_SNAPSHOT_HEADER):
        raise GrammarError("snapshot has an invalid header")
    return grammar.parse_snapshot(snapshot, lines[0])


def drift_diagnostic(expected: str, actual: str, source_name: str) -> str:
    changes = grammar.declaration_diff(parse_snapshot(expected), parse_snapshot(actual))
    return "\n".join((f"shell-warden config v2 grammar drift: {source_name}", *changes))
