export interface SplitBody {
  original: string;
  quoted: string | null;
}

export function splitQuoted(text: string): SplitBody {
  const lines = text.split("\n");

  let splitIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();

    // "On ... wrote:" pattern
    if (/^On .+ wrote:$/.test(line)) {
      splitIdx = i;
      break;
    }

    // "---------- Forwarded message ----------" pattern
    if (/^-{5,}\s*Forwarded message\s*-{5,}$/.test(line)) {
      splitIdx = i;
      break;
    }

    // Block of consecutive ">" lines through to the end
    if (line.startsWith(">") && i > 0) {
      let allQuoted = true;
      for (let j = i; j < lines.length; j++) {
        const l = lines[j].trim();
        if (l !== "" && !l.startsWith(">")) {
          allQuoted = false;
          break;
        }
      }
      if (allQuoted) {
        splitIdx = i;
        break;
      }
    }
  }

  if (splitIdx <= 0) {
    return { original: text, quoted: null };
  }

  const original = lines.slice(0, splitIdx).join("\n").replace(/\n+$/, "");
  const quoted = lines.slice(splitIdx).join("\n").replace(/^\n+/, "");

  if (!quoted.trim()) {
    return { original: text, quoted: null };
  }

  return { original, quoted };
}
