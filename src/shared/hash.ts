export function fnv1a32(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    // 32-bit FNV-1a: hash *= 16777619
    hash = (hash + (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24)) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function stableId(prefix: string, parts: string[]): string {
  return `${prefix}_${fnv1a32(parts.join("|"))}`;
}

export function normalizeForId(input: string): string {
  return input.trim().replace(/\s+/g, " ");
}

