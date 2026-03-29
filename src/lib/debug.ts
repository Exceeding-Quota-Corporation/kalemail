const DEV = import.meta.env.DEV;

export function log(area: string, message: string, data?: unknown) {
  if (!DEV) return;
  if (data !== undefined) {
    console.log(`[kalemail:${area}] ${message}`, data);
  } else {
    console.log(`[kalemail:${area}] ${message}`);
  }
}
