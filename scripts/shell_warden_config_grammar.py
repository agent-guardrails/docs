"""Normalize marked Rust grammar declarations and compare structural snapshots."""

from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Final, override

BEGIN_MARKER: Final = "// shell-warden-config-grammar: begin"
END_MARKER: Final = "// shell-warden-config-grammar: end"
DECLARATION_RE: Final = re.compile(r"\bpub\s+(?:struct|enum)\s+([A-Za-z_][A-Za-z0-9_]*)")
STRING: Final = r'"(?:\\.|[^"\\])*"'
TOKEN_RE: Final = re.compile(rf'{STRING}|::|=>|->|[A-Za-z_][A-Za-z0-9_]*|[0-9]+|[^\s]')
DECLARATION_OR_STRING_RE: Final = re.compile(rf"{STRING}|{DECLARATION_RE.pattern}")
ATTRIBUTE_TOKEN_RE: Final = re.compile(rf"{STRING}|#\[|\[|\]")


@dataclass(frozen=True, slots=True)
class GrammarError(Exception):
    detail: str

    @override
    def __str__(self) -> str:
        return self.detail


def _marked_region(source: str, begin_marker: str, end_marker: str) -> str:
    lines = source.splitlines(keepends=True)
    starts = [index for index, line in enumerate(lines) if line.strip() == begin_marker]
    ends = [index for index, line in enumerate(lines) if line.strip() == end_marker]
    if not starts:
        raise GrammarError("missing begin marker")
    if not ends:
        raise GrammarError("missing end marker")
    if len(starts) != 1 or len(ends) != 1:
        raise GrammarError("grammar source must contain exactly one marker pair")
    begin, end = starts[0], ends[0]
    if end < begin:
        raise GrammarError("end marker precedes begin marker")
    return "".join(lines[begin + 1 : end])


def _strip_comments(source: str) -> str:
    output: list[str] = []
    index = 0
    block_depth = 0
    in_string = False
    while index < len(source):
        pair = source[index : index + 2]
        char = source[index]
        if block_depth:
            if pair == "/*":
                block_depth += 1
                index += 2
            elif pair == "*/":
                block_depth -= 1
                index += 2
            else:
                if char == "\n":
                    output.append(char)
                index += 1
        elif in_string:
            output.append(char)
            if char == "\\" and index + 1 < len(source):
                index += 1
                output.append(source[index])
            elif char == '"':
                in_string = False
            index += 1
        elif pair == "//":
            newline = source.find("\n", index + 2)
            if newline < 0:
                break
            output.append("\n")
            index = newline + 1
        elif pair == "/*":
            output.append(" ")
            block_depth = 1
            index += 2
        else:
            if char == '"':
                in_string = True
            output.append(char)
            index += 1
    if block_depth:
        raise GrammarError("unbalanced block comment in grammar markers")
    if in_string:
        raise GrammarError("unterminated string literal in grammar markers")
    return "".join(output)


def _retain_serde_attributes(source: str) -> str:
    output: list[str] = []
    attribute_start = cursor = depth = 0
    for token in ATTRIBUTE_TOKEN_RE.finditer(source):
        symbol = token[0]
        if depth:
            if symbol in ("#[", "["):
                depth += 1
            elif symbol == "]":
                depth -= 1
                if depth == 0:
                    attribute = source[attribute_start : token.end()]
                    output.append(attribute if re.match(r"#\[\s*serde\b", attribute) else " ")
                    cursor = token.end()
        elif symbol == "#[":
            output.append(source[cursor : token.start()])
            attribute_start = token.start()
            depth = 1
    if depth:
        raise GrammarError("unbalanced Rust attribute in grammar markers")
    output.append(source[cursor:])
    return "".join(output)


def _attribute_start(source: str, cursor: int, declaration_start: int) -> int:
    start = end = declaration_start
    depth = 0
    for token in ATTRIBUTE_TOKEN_RE.finditer(source, cursor, declaration_start):
        symbol = token[0]
        if depth == 0 and symbol == "#[":
            if end == declaration_start or source[end:token.start()].strip():
                start = token.start()
            depth = 1
        elif depth:
            if symbol in ("#[", "["):
                depth += 1
            elif symbol == "]":
                depth -= 1
                if depth == 0:
                    end = token.end()
    return start if depth == 0 and not source[end:declaration_start].strip() else declaration_start


def _declaration_end(source: str, name: str, after_name: int) -> int:
    delimiters: list[str] = []
    for token in TOKEN_RE.finditer(source, after_name):
        symbol = token[0]
        if not delimiters and symbol in (";", "}", "pub"):
            raise GrammarError(f"malformed declaration `{name}`: expected a braced body")
        if symbol == "{" or (delimiters and symbol in ("(", "[")):
            delimiters.append({"{": "}", "(": ")", "[": "]"}[symbol])
        elif delimiters and symbol in ("}", ")", "]"):
            if delimiters.pop() != symbol:
                raise GrammarError(f"unbalanced declaration `{name}`")
            if not delimiters:
                return token.end()
    if delimiters:
        raise GrammarError(f"unbalanced declaration `{name}`")
    raise GrammarError(f"malformed declaration `{name}`: expected a braced body")


def _format_declaration(source: str) -> str:
    tokens = TOKEN_RE.findall(source)
    parts: list[str] = []
    cursor = 0
    while cursor < len(tokens):
        if tokens[cursor:cursor + 2] != ["#", "["]:
            parts.append(tokens[cursor])
            cursor += 1
            continue
        depth = 1
        start = cursor + 2
        for end in range(start, len(tokens)):
            depth += (tokens[end] == "[") - (tokens[end] == "]")
            if depth == 0:
                parts.append("#[" + " ".join(tokens[start:end]) + "]")
                cursor = end + 1
                break
        else:
            raise GrammarError("unbalanced Rust attribute in grammar markers")
    return " ".join(parts)


def normalize_grammar(
    source: str, header: str, *, begin_marker: str = BEGIN_MARKER, end_marker: str = END_MARKER
) -> str:
    region = _retain_serde_attributes(_strip_comments(_marked_region(source, begin_marker, end_marker)))
    declarations: dict[str, str] = {}
    cursor = 0
    previous_end = 0
    while match := DECLARATION_OR_STRING_RE.search(region, cursor):
        name = match.group(1)
        if name is None:
            cursor = match.end()
            continue
        if name in declarations:
            raise GrammarError(f"duplicate public declaration `{name}` between markers")
        end = _declaration_end(region, name, match.end())
        start = _attribute_start(region, previous_end, match.start())
        declarations[name] = _format_declaration(region[start:end])
        previous_end = cursor = end
    if not declarations:
        raise GrammarError("no public struct or enum declarations between markers")
    return "\n".join((header, *(declarations[name] for name in sorted(declarations)), ""))


def parse_snapshot(snapshot: str, header: str) -> dict[str, str]:
    lines = snapshot.splitlines()
    if not lines or lines[0] != header:
        raise GrammarError("snapshot has an invalid header")
    if len(lines) == 1:
        raise GrammarError("snapshot contains no declarations")
    declarations: dict[str, str] = {}
    for line in lines[1:]:
        match = next((token for token in DECLARATION_OR_STRING_RE.finditer(line) if token.group(1)), None)
        if match is None:
            raise GrammarError("snapshot contains a malformed declaration")
        name = match.group(1)
        if _attribute_start(line, 0, match.start()) != 0 or _declaration_end(line, name, match.end()) != len(line):
            raise GrammarError(f"snapshot contains a malformed declaration `{name}`")
        if name in declarations:
            raise GrammarError(f"snapshot contains duplicate declaration `{name}`")
        declarations[name] = line
    if list(declarations) != sorted(declarations):
        raise GrammarError("snapshot declarations are not name-sorted")
    return declarations


def declaration_diff(expected: dict[str, str], actual: dict[str, str]) -> list[str]:
    messages = []
    for name in sorted(expected.keys() - actual.keys()):
        messages.append(f"missing declaration: {name}")
    for name in sorted(actual.keys() - expected.keys()):
        messages.append(f"extra declaration: {name}")
    for name in sorted(expected.keys() & actual.keys()):
        if expected[name] != actual[name]:
            messages.extend(
                (
                    f"changed declaration: {name}",
                    f"- {expected[name]}",
                    f"+ {actual[name]}",
                ),
            )
    return messages
