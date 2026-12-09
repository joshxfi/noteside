// errors.ts — turn a thrown value into the reason part of an error toast.
//
// Toasts read "<action> failed: <reason>". The reason used to be `${e}`, which
// doubled prefixes: a JS Error stringifies as "Error: no such note", and the
// Rust commands already prefix their own messages ("rename failed: …",
// "io error: …"), so a toast could read "rename failed: rename failed: …".

/** The reason text of a thrown value, with leading "Error: ", "<word> failed: "
 *  and "io error: " prefixes stripped (repeatedly, so a stack of them goes
 *  too). Falls back to the raw text when stripping would leave nothing. */
export function cleanError(e: unknown): string {
  const raw = e instanceof Error ? e.message : typeof e === "string" ? e : String(e);
  let msg = raw.trim();
  for (;;) {
    const next = msg.replace(/^(?:error|io error|\w+ failed):\s*/i, "");
    if (next === msg) break;
    msg = next;
  }
  return msg || raw.trim() || "unknown error";
}
