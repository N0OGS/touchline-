/**
 * Touchline Coach - Share Code & QR Normalization Utilities
 * Handles flexible input formats:
 * - Direct codes: "TL-8492", "tl-8492", "TL 8492", "TL8492"
 * - Raw digits: "8492" -> "TL-8492"
 * - Deep links: "https://[domain]/?join_code=TL-8492"
 * - Mobile custom schemes: "touchline://join?code=TL-8492"
 */

export function normalizeShareCode(raw: string | null | undefined): string {
  if (!raw) return '';
  let str = String(raw).trim();

  // If input is a URL or query string containing join_code or code param
  if (str.includes('join_code=') || str.includes('code=')) {
    try {
      const match = str.match(/[?&](?:join_code|code)=([^&#\s]+)/i);
      if (match && match[1]) {
        str = decodeURIComponent(match[1]).trim();
      }
    } catch {
      // Fallback
    }
  }

  // If user pasted a full URL ending with the code (e.g. https://.../TL-8492)
  if (str.startsWith('http://') || str.startsWith('https://')) {
    const parts = str.split('?')[0].split('/');
    const last = parts[parts.length - 1];
    if (last && (last.toUpperCase().startsWith('TL') || /^[A-Z0-9]{4,6}$/i.test(last))) {
      str = last;
    }
  }

  str = str.toUpperCase().trim();

  // Handle TL prefix variations: "TL 8492", "TL-8492", "TL8492", "TL - 8492"
  const tlMatch = str.match(/^TL[\s\-_]*([A-Z0-9]{4,6})$/i);
  if (tlMatch && tlMatch[1]) {
    return `TL-${tlMatch[1].toUpperCase()}`;
  }

  // Handle raw 4-6 alphanumeric characters: "8492", "ABC1"
  if (/^[A-Z0-9]{4,6}$/.test(str)) {
    return `TL-${str}`;
  }

  return str;
}

export function isValidShareCode(code: string | null | undefined): boolean {
  if (!code) return false;
  const normalized = normalizeShareCode(code);
  return /^TL-[A-Z0-9]{4,6}$/.test(normalized);
}
