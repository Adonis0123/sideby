// ADR-0177: which skills a message calls by name behind other text, and what the AI is told about one.
// WHY: Chinese is written without spaces, so a name may touch the words around it; a path, a link or a tag is no name.
const CALL = /(?<![A-Za-z0-9_./:~$}\])<-])\/([A-Za-z0-9](?:[\w.:-]*[\w-])?)(?![\w/-]|[.:]\w)/g
const LEADING = /^(?:\s*\/[A-Za-z0-9][\w.:-]*(?=\s|$))+/

/** WHY: ADR-0177: the `/name`s behind other text. Those a message starts with are left out: Antigravity CLI runs them itself. */
export function skillCallsBehind(text: string): string[] {
  const from = LEADING.exec(text)?.[0].length ?? 0
  return [...new Set([...text.slice(from).matchAll(CALL)].map((m) => m[1]!))]
}

export const agyNote = (name: string, file: string): string =>
  `The user's message contains /${name}, which is the name of a skill. If they are asking you to run it, read ${file} and follow it for this message. If they only mention it, do not run it.`
