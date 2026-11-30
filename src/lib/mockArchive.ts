import { diffArrays } from "diff";
import type { ArchiveDiff, ArchiveRevision, DiffLine, DiffLineKind } from "../types";

interface Entry {
  revision: ArchiveRevision;
  content: string | null;
}

const logs = new Map<string, Entry[]>();

export function mockId() {
  const bytes = crypto.getRandomValues(new Uint8Array(20));
  return Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("");
}

// Compare line terminators too, as the native archive does for CRLF and final newlines.
function between(
  oldText: string,
  newText: string,
  fromHash: string | null,
  toHash: string
): ArchiveDiff {
  const split = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  const lines: DiffLine[] = [];
  let oldLine = 0,
    newLine = 0,
    additions = 0,
    deletions = 0;
  for (const part of diffArrays(split(oldText), split(newText))) {
    const kind: DiffLineKind = part.added ? "added" : part.removed ? "removed" : "context";
    if (part.added) additions += part.count;
    if (part.removed) deletions += part.count;
    for (const text of part.value) {
      lines.push({
        kind,
        text: text.replace(/\r?\n$/, ""),
        oldLine: part.added ? null : ++oldLine,
        newLine: part.removed ? null : ++newLine,
      });
    }
  }
  return { fromHash, toHash, lines, additions, deletions };
}

function resolve(id: string, hash: string): Entry {
  if (!/^[\da-f]{7,64}$/i.test(hash)) throw new Error("Invalid revision hash");
  const matches = logs.get(id)?.filter((e) => e.revision.hash.startsWith(hash.toLowerCase())) ?? [];
  if (matches.length !== 1)
    throw new Error(matches.length ? "Ambiguous revision hash" : "Archive revision not found");
  return matches[0];
}

export function mockHistory(id: string) {
  return (logs.get(id) ?? []).map((e) => ({ ...e.revision }));
}

export function mockRevisionContent(id: string, hash: string) {
  const { content } = resolve(id, hash);
  if (content === null) throw new Error("Archive does not exist at this revision");
  return content;
}

export function mockDiff(id: string, hash: string, compareTo?: string) {
  const target = resolve(id, hash);
  const log = logs.get(id)!;
  const base = compareTo !== undefined ? resolve(id, compareTo) : log[log.indexOf(target) + 1];
  return between(
    base?.content ?? "",
    target.content ?? "",
    base?.revision.hash ?? null,
    target.revision.hash
  );
}

export function mockCommit(id: string, content: string | null, message?: string, force = false) {
  const log = logs.get(id) ?? [];
  if (force || log[0]?.content !== content) {
    const hash = mockId();
    const { additions, deletions } = between(log[0]?.content ?? "", content ?? "", null, hash);
    const revision = {
      hash,
      shortHash: hash.slice(0, 7),
      timestamp: Date.now(),
      additions,
      deletions,
      message:
        message?.trim() ||
        (log.length ? `Update (+${additions} -${deletions} lines)` : "Initial archive"),
    };
    log.unshift({ revision, content });
    logs.set(id, log);
  }
  return { headCommit: log[0].revision.shortHash, versionCount: log.length };
}
