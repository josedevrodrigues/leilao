const brlFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const timeFormatter = new Intl.DateTimeFormat('pt-BR', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

const shortDateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Formats integer cents to BRL currency string, e.g. 200000 -> "R$ 2.000,00"
 */
export function formatBRL(cents) {
  const safe = Number.isFinite(cents) ? cents : 0;
  return brlFormatter.format(safe / 100);
}

/**
 * Formats integer cents to plain numeric input string in pt-BR, e.g. 200000 -> "2.000,00"
 */
export function formatCurrencyInput(cents) {
  const safe = Math.max(0, Math.round(Number(cents) || 0));
  return (safe / 100).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Parses a user currency string ("2.000,00", "2000", "150,50", "R$ 500") into integer cents.
 * Returns null if invalid.
 */
export function parseBRLToCents(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) return null;
    return Math.round(input * 100);
  }
  const raw = String(input ?? '').trim();
  if (!raw) return null;

  // Strip currency symbol and spaces
  let cleaned = raw.replace(/[R$\s]/gi, '');
  if (!cleaned) return null;

  // Handle pt-BR ("2.000,50") vs US ("2000.50") vs plain integer ("2000")
  if (cleaned.includes(',') && cleaned.includes('.')) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      // 2.000,50 -> 2000.50
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // 2,000.50 -> 2000.50
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (cleaned.includes(',')) {
    cleaned = cleaned.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(cleaned)) {
    // 2.000 -> 2000 (thousand separator without decimals)
    cleaned = cleaned.replace(/\./g, '');
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

export function formatTime(iso) {
  if (!iso) return '';
  try {
    return timeFormatter.format(new Date(iso));
  } catch {
    return '';
  }
}

export function formatDateTime(iso) {
  if (!iso) return '';
  try {
    return shortDateTimeFormatter.format(new Date(iso));
  } catch {
    return '';
  }
}

export function getInitials(name) {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
