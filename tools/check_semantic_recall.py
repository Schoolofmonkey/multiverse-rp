from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parent.parent
LINUX_FILE = ROOT / "linux" / "multiverse-rp" / "multiverse_vector_memory.py"
WINDOWS_FILE = ROOT / "windows" / "Multiverse RP" / "server" / "multiverse_vector_memory.py"

assert LINUX_FILE.read_bytes() == WINDOWS_FILE.read_bytes(), "multiverse_vector_memory.py copies differ"

sys.path.insert(0, str(LINUX_FILE.parent))
import multiverse_vector_memory as vm  # noqa: E402

# Closed thinking blocks and scene headers are stripped cleanly.
closed = (
    "*[🕰️ 9:00 PM | 🗓️ Day 1 | 📍 Diner | Clear]*\n"
    "<think>internal planning notes</think>\n"
    "Visible reply line.\n"
    "<reasoning>more hidden notes</reasoning>\n"
    "Final line."
)
visible = vm._visible_text(closed)
assert "internal planning notes" not in visible, visible
assert "more hidden notes" not in visible, visible
assert "🕰️" not in visible, visible
assert visible == "Visible reply line.\n\nFinal line.", repr(visible)

# Unmatched <think> tag (e.g. quoted in dialogue) must NOT truncate the rest of the message.
unmatched = 'She laughed. "Wait, why did the log print <think> there?" Then she handed over the key.'
assert vm._visible_text(unmatched) == unmatched, repr(vm._visible_text(unmatched))
assert vm._chunks(unmatched) == [unmatched], vm._chunks(unmatched)

# Mixed unmatched + closed block keeps surrounding text and strips only the closed block.
mixed = 'Before <think> quote. <analysis>hidden</analysis> After the tag.'
assert vm._visible_text(mixed) == 'Before <think> quote.  After the tag.', repr(vm._visible_text(mixed))

# Quoted "<think>example</think>" must remain intact.
quoted_pair = 'She reads aloud, "<think>example</think>" and keeps walking.'
assert vm._visible_text(quoted_pair) == quoted_pair, repr(vm._visible_text(quoted_pair))

# A quoted "<think>" followed later by a real <think>...</think> block must only strip the real block.
quoted_then_real = 'She laughs, "Why did it print <think>?" Then she sighs. <think>real hidden note</think> She hands over the key.'
assert vm._visible_text(quoted_then_real) == 'She laughs, "Why did it print <think>?" Then she sighs.  She hands over the key.', repr(vm._visible_text(quoted_then_real))

# A curly-quoted "<think>" followed by a real block behaves identically.
curly_then_real = 'She says, “Is <think> a tag?” <think>secret</think> She nods.'
assert vm._visible_text(curly_then_real) == 'She says, “Is <think> a tag?”  She nods.', repr(vm._visible_text(curly_then_real))

# An inch mark (5'10") must not start a quoted span and suppress stripping a real block.
inch_mark = "He is 5'10\" tall. <think>hidden</think> Done."
assert vm._visible_text(inch_mark) == "He is 5'10\" tall.  Done.", repr(vm._visible_text(inch_mark))

# Backtick spans and single-quoted tags must remain intact, while apostrophes (Mara's) do not mask real blocks.
backtick_pair = "Look at `<think>example</think>` in the log."
assert vm._visible_text(backtick_pair) == backtick_pair, repr(vm._visible_text(backtick_pair))

backtick_then_real = "The tag `<think>` came first. <think>real hidden</think> Visible."
assert vm._visible_text(backtick_then_real) == "The tag `<think>` came first.  Visible.", repr(vm._visible_text(backtick_then_real))

single_straight = "She wrote '<think>example</think>' on the board."
assert vm._visible_text(single_straight) == single_straight, repr(vm._visible_text(single_straight))

single_curly = "She wrote ‘<think>example</think>’ on the board."
assert vm._visible_text(single_curly) == single_curly, repr(vm._visible_text(single_curly))

apostrophe = "Mara's journal mentions <think>real hidden</think> and Bob's note stays."
assert vm._visible_text(apostrophe) == "Mara's journal mentions  and Bob's note stays.", repr(vm._visible_text(apostrophe))

print("Semantic recall closed-think stripping, literal-span masking, apostrophe safety and parity passed.")
