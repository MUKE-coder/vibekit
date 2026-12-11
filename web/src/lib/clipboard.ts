/**
 * Copy to the clipboard, trying the async API first and the legacy selection
 * path second. The async API rejects outright in a few real situations: an
 * embedded webview that never granted clipboard-write, a page served over
 * plain http on a LAN address, Safari when the gesture has already been spent.
 *
 * Returns whether anything actually reached the clipboard. Callers are meant
 * to check it: a Copied badge over an empty clipboard sends someone to their
 * agent with nothing to paste, and they have no way to tell.
 */
export async function writeClipboard(text: string): Promise<boolean> {
  if (typeof document === "undefined") return false;

  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the legacy path.
  }

  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "0";
    ta.style.left = "-9999px";
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, text.length);
    const ok = document.execCommand("copy");
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
