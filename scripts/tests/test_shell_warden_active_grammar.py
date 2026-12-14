from __future__ import annotations

import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from typing import Final

from scripts.shell_warden_config_grammar import GrammarError, normalize_grammar

ROOT: Final = Path(__file__).resolve().parents[2]
CLI: Final = "scripts/generate-shell-warden-v4-grammar.py"
HEADER: Final = "# shell-warden config v4 structural grammar snapshot"
DEFAULT_SNAPSHOT: Final = "schemas/shell-warden.config.v4.grammar.snapshot"
BEGIN: Final = "// shell-warden-config-grammar: begin"
END: Final = "// shell-warden-config-grammar: end"
ITEM: Final = "pub struct Item { pub value: bool, }"
SNAPSHOT: Final = f"{HEADER}\n#[serde ( default )] pub struct Item {{ pub value : bool , }}\n"


def grammar(*declarations: str) -> str:
    return "\n".join((BEGIN, *declarations, END, ""))


class GrammarParserTests(unittest.TestCase):
    def test_comments_formatting_and_declaration_order_do_not_affect_snapshot(self) -> None:
        compact = grammar("#[serde(default)] " + ITEM, "pub enum Zebra { One, Two, }")
        formatted = grammar(
            "pub enum Zebra {\n  One, Two,\n}",
            "/* before /* nested */ */ #[serde( default )]",
            "pub/* separator */struct Item { // field\n pub value : bool , /* after */ }",
        )

        self.assertEqual(normalize_grammar(compact, HEADER), normalize_grammar(formatted, HEADER))

    def test_snapshot_preserves_serde_strings_and_lifetimes(self) -> None:
        source = grammar(
            '#[derive(Debug)] #[serde(rename = "pub struct NotADeclaration [ ]")]',
            "pub struct Borrowed<'a> { pub value: &'a str, }",
        )
        expected = (
            f'{HEADER}\n#[serde ( rename = "pub struct NotADeclaration [ ]" )] '
            "pub struct Borrowed < ' a > { pub value : & ' a str , }\n"
        )

        self.assertEqual(expected, normalize_grammar(source, HEADER))

    def test_rejects_malformed_grammar(self) -> None:
        for condition, source, diagnostic in [
            ("missing begin", ITEM + "\n" + END, "missing begin marker"),
            ("missing end", BEGIN + "\n" + ITEM, "missing end marker"),
            ("duplicate marker", grammar(ITEM) + END, "exactly one marker pair"),
            ("reversed markers", f"{END}\n{ITEM}\n{BEGIN}", "end marker precedes begin marker"),
            ("empty region", grammar("/* only a comment */"), "no public struct or enum"),
            ("duplicate name", grammar(ITEM, "pub enum Item { Other }"), "duplicate public declaration `Item`"),
            ("missing body", grammar("pub struct Incomplete", ITEM), "malformed declaration `Incomplete`"),
            ("non-braced body", grammar("pub struct Unit;", ITEM), "malformed declaration `Unit`"),
            ("unclosed body", grammar("pub struct Unclosed { fn_like: Token("), "unbalanced declaration `Unclosed`"),
            ("unclosed comment", grammar(ITEM, "/* unfinished"), "unbalanced block comment"),
            ("unclosed string", grammar('#[serde(rename = "unfinished)]', ITEM), "unterminated string literal"),
            ("unclosed attribute", grammar("#[serde(rename = \"item\")", ITEM), "unbalanced Rust attribute"),
        ]:
            with self.subTest(condition=condition):
                with self.assertRaisesRegex(GrammarError, diagnostic):
                    normalize_grammar(source, HEADER)


class GrammarCliTests(unittest.TestCase):
    def setUp(self) -> None:
        tmp = os.environ.get("TMPDIR")
        if not tmp:
            self.fail("TMPDIR is required for isolated contract checks")
        directory = tempfile.TemporaryDirectory(prefix=".shell-warden-grammar-", dir=tmp)
        self.addCleanup(directory.cleanup)
        self.workspace = Path(directory.name)
        self.checkout = self.workspace / "docs"
        (self.checkout / "scripts").mkdir(parents=True)
        (self.checkout / "schemas").mkdir()
        for script in (CLI, "scripts/shell_warden_config_grammar.py"):
            shutil.copyfile(ROOT / script, self.checkout / script)
        self.source = self.workspace / "checker.rs"
        self.source.write_text(grammar("#[serde(default)]", ITEM), encoding="utf-8")
        self.snapshot = self.workspace / "custom.snapshot"

    def run_cli(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [sys.executable, "-B", str(self.checkout / CLI), "--grammar-file", str(self.source), *args],
            cwd=self.workspace,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )

    def test_generate_and_check_default_snapshot_relative_to_docs_checkout(self) -> None:
        generate = self.run_cli()
        self.assertEqual(0, generate.returncode, generate.stderr)
        default = self.checkout / DEFAULT_SNAPSHOT
        self.assertEqual(SNAPSHOT, default.read_text(encoding="utf-8"))
        os.utime(default, (1_000_000_000, 1_000_000_000))
        before = default.stat().st_mtime_ns

        check = self.run_cli("--check")

        self.assertEqual(0, check.returncode, check.stderr)
        self.assertEqual(SNAPSHOT, default.read_text(encoding="utf-8"))
        self.assertEqual(before, default.stat().st_mtime_ns)
        self.assertFalse((self.workspace / DEFAULT_SNAPSHOT).exists())

    def test_check_reports_declaration_drift_without_rewriting_explicit_snapshot(self) -> None:
        expected = SNAPSHOT + "pub enum Removed { Yes }\n"
        self.snapshot.write_text(expected, encoding="utf-8")
        self.source.write_text(grammar(
            '#[serde(rename = "renamed")]',
            "pub struct Item { pub renamed: bool, }",
            "pub enum Added { Yes }",
        ), encoding="utf-8")

        result = self.run_cli("--snapshot", str(self.snapshot), "--check")

        self.assertEqual(1, result.returncode, result.stderr)
        for detail in ("changed declaration: Item", "pub value", "pub renamed",
                       "extra declaration: Added", "missing declaration: Removed"):
            self.assertIn(detail, result.stderr)
        self.assertEqual(expected, self.snapshot.read_text(encoding="utf-8"))

    def test_check_detects_snapshot_line_ending_drift(self) -> None:
        original = SNAPSHOT.replace("\n", "\r\n").encode()
        self.snapshot.write_bytes(original)

        result = self.run_cli("--snapshot", str(self.snapshot), "--check")

        self.assertEqual(1, result.returncode, result.stderr)
        self.assertIn("snapshot formatting differs", result.stderr)
        self.assertEqual(original, self.snapshot.read_bytes())

    def test_check_of_missing_snapshot_exits_two_without_creating_it(self) -> None:
        result = self.run_cli("--snapshot", str(self.snapshot), "--check")

        self.assertEqual(2, result.returncode, result.stderr)
        self.assertIn(str(self.snapshot), result.stderr)
        self.assertFalse(self.snapshot.exists())

    def test_check_of_malformed_snapshot_exits_two_without_rewriting_it(self) -> None:
        for condition, original, diagnostic in [
            ("invalid header", f"# wrong header\n{ITEM}\n", "invalid header"),
            ("no declarations", f"{HEADER}\n", "no declarations"),
            ("invalid declaration", f"{HEADER}\nnot a declaration\n", "malformed declaration"),
            ("broken declaration", f"{HEADER}\npub struct Item {{\n", "unbalanced declaration `Item`"),
            ("duplicate name", f"{HEADER}\n{ITEM}\n{ITEM}\n", "duplicate declaration `Item`"),
            ("not sorted", f"{HEADER}\npub enum Zebra {{ One }}\n{ITEM}\n", "not name-sorted"),
        ]:
            with self.subTest(condition=condition):
                self.snapshot.write_text(original, encoding="utf-8")

                result = self.run_cli("--snapshot", str(self.snapshot), "--check")

                self.assertEqual(2, result.returncode, result.stderr)
                self.assertIn(diagnostic, result.stderr)
                self.assertNotIn("Traceback", result.stderr)
                self.assertEqual(original, self.snapshot.read_text(encoding="utf-8"))

    def test_malformed_or_missing_source_does_not_replace_snapshot(self) -> None:
        self.snapshot.write_text(SNAPSHOT, encoding="utf-8")
        for condition, source, diagnostic in [
            ("malformed", b"pub struct Item {}", "missing begin marker"),
            ("invalid encoding", b"\xff", "can't decode"),
            ("missing", None, str(self.source)),
        ]:
            with self.subTest(condition=condition):
                if source is None:
                    self.source.unlink()
                else:
                    self.source.write_bytes(source)

                result = self.run_cli("--snapshot", str(self.snapshot))

                self.assertEqual(2, result.returncode, result.stderr)
                self.assertIn(diagnostic, result.stderr)
                self.assertNotIn("Traceback", result.stderr)
                self.assertEqual(SNAPSHOT, self.snapshot.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
