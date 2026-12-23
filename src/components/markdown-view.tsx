import type { ReactNode } from "react";

type Align = "left" | "center" | "right";

type Block =
  | { type: "h"; level: number; text: string }
  | { type: "p"; text: string }
  | { type: "code"; lang: string; text: string }
  | { type: "quote"; text: string }
  | { type: "ul"; items: Array<{ depth: number; text: string; checked?: boolean }> }
  | { type: "ol"; items: Array<{ n: string; text: string }> }
  | { type: "table"; rows: string[][]; aligns: Align[] }
  | { type: "hr" };

function splitRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split(/(?<!\\)\|/).map((cell) => cell.replace(/\\\|/g, "|").trim());
}

function isSeparator(line: string): boolean {
  const cells = splitRow(line);
  return cells.length > 0 && cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\\/g, "")));
}

function parseAligns(line: string): Align[] {
  return splitRow(line).map((cell) => {
    const clean = cell.replace(/\\/g, "");
    if (clean.startsWith(":") && clean.endsWith(":")) return "center";
    if (clean.endsWith(":")) return "right";
    return "left";
  });
}

function parseBlocks(source: string): Block[] {
  const lines = source.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const fence = /^```([a-zA-Z0-9_+-]*)/.exec(line.trim());
    if (fence) {
      const lang = fence[1] ?? "";
      const buf: string[] = [];
      i += 1;
      while (i < lines.length && !/^```/.test((lines[i] ?? "").trim())) {
        buf.push(lines[i] ?? "");
        i += 1;
      }
      i += 1;
      blocks.push({ type: "code", lang, text: buf.join("\n") });
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ type: "h", level: heading[1]?.length ?? 1, text: heading[2] ?? "" });
      i += 1;
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line.trim())) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }
    if (line.trim().startsWith("|")) {
      const rows: string[][] = [];
      let aligns: Align[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
        const current = lines[i] ?? "";
        if (isSeparator(current)) {
          aligns = parseAligns(current);
        } else {
          rows.push(splitRow(current));
        }
        i += 1;
      }
      if (rows.length) blocks.push({ type: "table", rows, aligns });
      continue;
    }
    if (/^\s*>/.test(line)) {
      const buf: string[] = [];
      while (i < lines.length && /^\s*>/.test(lines[i] ?? "")) {
        buf.push((lines[i] ?? "").replace(/^\s*>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "quote", text: buf.join("\n") });
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      const items: Array<{ depth: number; text: string; checked?: boolean }> = [];
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i] ?? "")) {
        const match = /^(\s*)[-*+]\s+(.*)$/.exec(lines[i] ?? "");
        const depth = Math.floor((match?.[1]?.length ?? 0) / 2);
        const rawText = match?.[2] ?? "";
        const task = /^\[([ xX])\]\s+(.*)$/.exec(rawText);
        if (task) {
          items.push({ depth, text: task[2] ?? "", checked: (task[1] ?? "").toLowerCase() === "x" });
        } else {
          items.push({ depth, text: rawText });
        }
        i += 1;
      }
      blocks.push({ type: "ul", items });
      continue;
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items: Array<{ n: string; text: string }> = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? "")) {
        const match = /^\s*(\d+)\.\s+(.*)$/.exec(lines[i] ?? "");
        items.push({ n: match?.[1] ?? "1", text: match?.[2] ?? "" });
        i += 1;
      }
      blocks.push({ type: "ol", items });
      continue;
    }
    const buf = [line];
    i += 1;
    while (
      i < lines.length &&
      (lines[i] ?? "").trim() &&
      !/^(#{1,6}\s|```|\s*[-*+]\s+|\s*\d+\.\s+|\s*>|\||(-{3,}|\*{3,}|_{3,})$)/.test(lines[i] ?? "")
    ) {
      buf.push(lines[i] ?? "");
      i += 1;
    }
    blocks.push({ type: "p", text: buf.join(" ") });
  }
  return blocks;
}

function safeHref(href: string): string | null {
  const trimmed = href.trim();
  if (/^https?:\/\//i.test(trimmed) || /^mailto:/i.test(trimmed) || /^#/.test(trimmed)) return trimmed;
  return null;
}

function safeImgSrc(src: string): string | null {
  const trimmed = src.trim();
  if (/^https?:\/\//i.test(trimmed) || /^data:image\//i.test(trimmed)) return trimmed;
  return null;
}

function inline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const re =
    /(`[^`]+`)|!\[([^\]]*)\]\(([^)\s]+)\)|(\*\*\*[^*]+?\*\*\*)|(\*\*[^*]+?\*\*)|(\*[^*]+?\*)|(~~[^~]+?~~)|\[([^\]\n]+)\]\(([^)\s]+)\)/g;
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(re)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push(text.slice(last, index));
    const token = match[0];
    if (token.startsWith("`")) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith("![")) {
      const alt = match[2] ?? "";
      const src = safeImgSrc(match[3] ?? "");
      nodes.push(
        src ? (
          <img key={key} className="md-img" src={src} alt={alt} loading="lazy" />
        ) : (
          <span key={key} className="md-img-fallback">
            {alt || "Gambar"}
          </span>
        ),
      );
    } else if (token.startsWith("***")) {
      nodes.push(
        <strong key={key}>
          <em>{inline(token.slice(3, -3))}</em>
        </strong>,
      );
    } else if (token.startsWith("**")) {
      nodes.push(<strong key={key}>{inline(token.slice(2, -2))}</strong>);
    } else if (token.startsWith("*")) {
      nodes.push(<em key={key}>{inline(token.slice(1, -1))}</em>);
    } else if (token.startsWith("~~")) {
      nodes.push(<del key={key}>{inline(token.slice(2, -2))}</del>);
    } else {
      const href = safeHref(match[9] ?? "");
      const label = match[8] ?? "";
      nodes.push(
        href ? (
          <a key={key} href={href} target={href.startsWith("#") ? undefined : "_blank"} rel="noreferrer">
            {inline(label)}
          </a>
        ) : (
          <span key={key}>{inline(label)}</span>
        ),
      );
    }
    key += 1;
    last = index + token.length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

export function MarkdownView({ source }: { source: string }) {
  const blocks = parseBlocks(source);
  return (
    <div className="md-preview">
      {blocks.map((block, index) => {
        if (block.type === "h") {
          const Tag = `h${block.level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
          return (
            <Tag key={index} className={`md-h md-h${block.level}`}>
              {inline(block.text)}
            </Tag>
          );
        }
        if (block.type === "code") {
          return (
            <div key={index} className="md-code-wrap">
              {block.lang ? <span className="md-code-lang">{block.lang}</span> : null}
              <pre className="md-code">
                <code>{block.text}</code>
              </pre>
            </div>
          );
        }
        if (block.type === "quote") return <blockquote key={index}>{inline(block.text)}</blockquote>;
        if (block.type === "hr") return <hr key={index} />;
        if (block.type === "ul") {
          const hasTasks = block.items.some((item) => item.checked !== undefined);
          return (
            <ul key={index} className={hasTasks ? "md-task-list" : undefined}>
              {block.items.map((item, itemIndex) => (
                <li
                  key={itemIndex}
                  className={`md-indent md-indent-${Math.min(item.depth, 6)}${item.checked !== undefined ? " md-task-item" : ""}`}
                >
                  {item.checked !== undefined ? (
                    <input type="checkbox" checked={item.checked} readOnly aria-label={item.text} />
                  ) : null}
                  <span>{inline(item.text)}</span>
                </li>
              ))}
            </ul>
          );
        }
        if (block.type === "ol") {
          return (
            <ol key={index}>
              {block.items.map((item, itemIndex) => (
                <li key={itemIndex} value={Number(item.n)}>
                  {inline(item.text)}
                </li>
              ))}
            </ol>
          );
        }
        if (block.type === "table") {
          const [head, ...body] = block.rows;
          return (
            <div key={index} className="md-table-wrap">
              <table>
                {head ? (
                  <thead>
                    <tr>
                      {head.map((cell, cellIndex) => (
                        <th key={cellIndex} style={{ textAlign: block.aligns[cellIndex] ?? "left" }}>
                          {inline(cell)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                ) : null}
                <tbody>
                  {body.map((row, rowIndex) => (
                    <tr key={rowIndex}>
                      {row.map((cell, cellIndex) => (
                        <td key={cellIndex} style={{ textAlign: block.aligns[cellIndex] ?? "left" }}>
                          {inline(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        return <p key={index}>{inline(block.text)}</p>;
      })}
    </div>
  );
}
