import { pasteUrlEdit } from "../../markdown/src/index.ts";
import type { HostPosition } from "../../markdown/src/index.ts";
import { toCursor } from "./session.ts";
import type { BytePosition, Session } from "./session.ts";
import { snippetText } from "./vscode/engine.ts";

export type PasteRequest = {
  tick: number;
  start: BytePosition;
  end: BytePosition;
  text: string;
};

export type PasteReply = { link: string | false } | { resync: true };

function samePosition(a: HostPosition, b: HostPosition) {
  return a.line === b.line && a.character === b.character;
}

export async function handlePaste(session: Session, request: PasteRequest): Promise<PasteReply> {
  const start = toCursor(session, request.start);
  const end = toCursor(session, request.end);
  if (session.stale || request.tick !== session.tick || !start || !end) return { resync: true };
  const host = session.listEditing?.host;
  const edit = host && (await pasteUrlEdit(host, { start, end }, request.text));
  if (!edit) return { link: false };
  if (!samePosition(edit.range.start, start) || !samePosition(edit.range.end, end))
    throw new Error("the paste edit does not replace the selection");
  return { link: snippetText(edit.snippet) };
}
