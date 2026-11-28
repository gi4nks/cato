export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function validDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number(value.slice(0, 4)) < 1) return false;
  const d = new Date(`${value}T12:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export interface StatusSection { header: string; body: string; start: number; end: number; date?: string }

/** Only real level-two headings count. Ignore fenced Markdown examples. */
export function sectionHeaders(content: string): { header: string; start: number; end: number }[] {
  const headers = [];
  let offset = 0;
  let fence: string | undefined;
  let fenceSize = 0;
  for (const line of content.split(/(?<=\n)/)) {
    const clean = line.replace(/\r?\n$/, '');
    const marker = clean.match(/^ {0,3}(`{3,}|~{3,})(.*)$/);
    if (marker) {
      if (!fence) { fence = marker[1][0]; fenceSize = marker[1].length; }
      else if (marker[1][0] === fence && marker[1].length >= fenceSize && !marker[2].trim()) fence = undefined;
    } else if (!fence && /^ {0,3}##[ \t]+[^#]/.test(clean)) {
      headers.push({ header: clean.trim(), start: offset, end: offset + clean.length });
    }
    offset += line.length;
  }
  return headers;
}

export function parseSection(content: string, number: number): StatusSection | null {
  if (!Number.isInteger(number) || number < 1) throw new Error('Section number must be a positive integer');
  const headings = sectionHeaders(content);
  const matches = headings.filter(h => {
    const m = h.header.match(/^##[ \t]+[^\d\n]*?(\d+)[.:][ \t]+Implementation[ \t]+Status(?:[ \t]|$)/i);
    return m && Number(m[1]) === number;
  });
  if (matches.length !== 1) return null;
  const head = matches[0];
  const next = headings.find(h => h.start > head.start);
  const end = next?.start ?? content.length;
  const dates = [...head.header.matchAll(/Last[ \t]+Updated:[ \t]*(\d{4}-\d{2}-\d{2})(?=[) \t]|$)/gi)];
  const date = dates.length === 1 && validDate(dates[0][1]) ? dates[0][1] : undefined;
  return { ...head, end, body: content.slice(head.end, end).trim(), date };
}

export function sectionTemplate(projectName: string, number = 11): string {
  return `# ${projectName}\n\nThis project uses Agent-Protocol. Follow the agent-protocol skill.\n\n## ${number}. Implementation Status (Last Updated: ${today()})\n\n### Recently Completed\n\n### Current Architecture Snapshot\n\nDescribe the current implementation.\n\n### Known Active Areas\n\n### Known Gaps / TODOs\n\n`;
}
