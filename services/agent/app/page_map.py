"""Helpers for the DOM page map: element lookup, id validation and compact text for the model."""

from __future__ import annotations

import re
from collections.abc import Iterable
from urllib.parse import urlsplit

from app.protocol import PageElement, PageMap

MAX_RENDER_CHARS = 6000
MAX_OPTIONS_SHOWN = 12
MAX_VALUE_CHARS = 60
TITLE_SEPARATORS = re.compile(r"\s+[·|\-–—]\s+")
# Page text must never look like the app's own "[SYSTEM EVENT]" messages to the model.
SYSTEM_EVENT_MARKER = re.compile(r"\[\s*system\s+event\s*\]", re.IGNORECASE)


def find_element(page: PageMap | None, element_id: str) -> PageElement | None:
    if page is None:
        return None
    return next((el for el in page.elements if el.id == element_id), None)


def find_by_label(page: PageMap | None, label: str) -> PageElement | None:
    """First enabled element whose label matches (case-insensitive), preferring on-screen ones."""
    if page is None:
        return None
    wanted = label.strip().lower()
    matches = [el for el in page.elements if el.label.strip().lower() == wanted and not el.disabled]
    return next((el for el in matches if el.inViewport), matches[0] if matches else None)


def unknown_ids(page: PageMap | None, ids: Iterable[str]) -> list[str]:
    """Ids that are not in the page map (all of them when there is no page map)."""
    known = {el.id for el in page.elements} if page else set()
    return [i for i in ids if i not in known]


def element_targets(page: PageMap, ids: Iterable[str]) -> dict[str, tuple[str, str]]:
    """(role, label) of each element, to check later that an id still means the same control."""
    return {el.id: (el.role, el.label) for i in ids if (el := find_element(page, i))}


def changed_targets(page: PageMap, targets: dict[str, tuple[str, str]]) -> list[str]:
    """Ids that are gone from the page or now have a different role or label."""
    current = element_targets(page, targets)
    return [i for i, target in targets.items() if current.get(i) != target]


def page_key(url: str) -> str:
    """URL without the fragment: two page maps with the same key are the same page."""
    parts = urlsplit(url)
    query = f"?{parts.query}" if parts.query else ""
    return f"{parts.scheme}://{parts.netloc}{parts.path.rstrip('/') or '/'}{query}"


def page_path(url: str) -> str:
    return urlsplit(url).path or "/"


def seeing_label(page: PageMap) -> str:
    """Page title without the product suffix: 'Settings · Acme' -> 'Settings'."""
    title = TITLE_SEPARATORS.split(page.title.strip(), maxsplit=1)[0].strip()
    return title or page_path(page.url)


def _clip(text: str, limit: int) -> str:
    text = " ".join(text.split())
    return text if len(text) <= limit else text[: limit - 1] + "…"


def _state(el: PageElement) -> str:
    if el.options is not None:
        shown = ", ".join(_clip(o, 30) for o in el.options[:MAX_OPTIONS_SHOWN])
        more = len(el.options) - MAX_OPTIONS_SHOWN
        suffix = f", +{more} more" if more > 0 else ""
        current = f"value={_clip(el.value or '', MAX_VALUE_CHARS)!r} " if el.value else ""
        return f"{current}options=[{shown}{suffix}]"
    if el.checked is not None:
        return "checked" if el.checked else "unchecked"
    if el.value is not None:
        return f"value={_clip(el.value, MAX_VALUE_CHARS)!r}"
    if el.href:
        return f"href={el.href}"
    return ""


def render_element(el: PageElement) -> str:
    flags = [
        flag
        for flag, on in (
            ("disabled", el.disabled),
            ("required", el.required),
            ("off-screen", not el.inViewport),
        )
        if on
    ]
    if el.placeholder and not el.value:
        flags.append(f"placeholder={_clip(el.placeholder, 40)!r}")
    parts = [el.id, el.role, _clip(el.label, 80) or "(no label)", _state(el)]
    parts.append(" ".join(flags))
    parts.append(f"section: {_clip(el.section, 40)}" if el.section else "")
    return " | ".join(p for p in parts if p)


def render_page_map(page: PageMap, max_chars: int = MAX_RENDER_CHARS) -> str:
    """Compact text view of the page: header lines, then one line per element."""
    header = [f"URL: {page.url}", f"Title: {page.title}"]
    if page.headings:
        header.append("Headings: " + " / ".join(_clip(h, 60) for h in page.headings))
    if page.dialogs:
        header.append("Open dialogs/menus: " + " / ".join(_clip(d, 60) for d in page.dialogs))
    if page.notices:
        header.append("Messages on screen: " + " / ".join(_clip(n, 120) for n in page.notices))
    header.append("Elements (id | role | label | state | flags | section):")
    lines = list(header)
    used = sum(len(line) + 1 for line in lines)
    for index, el in enumerate(page.elements):
        line = render_element(el)
        if used + len(line) + 1 > max_chars:
            lines.append(f"… {len(page.elements) - index} more elements not shown")
            break
        lines.append(line)
        used += len(line) + 1
    if not page.elements:
        lines.append("(no interactive elements visible)")
    return SYSTEM_EVENT_MARKER.sub("(page text)", "\n".join(lines))
