export function formatRelativeTime(date: Date): string {
  const now = Date.now();
  const diff = now - date.getTime();

  if (diff < 0) return "just now";

  const seconds = Math.floor(diff / 1000);
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}min ago`;
  if (hours < 24) return `${hours}hr ago`;
  if (days < 7) return `${days}d ago`;

  const currentYear = new Date().getFullYear();
  const month = date.toLocaleString(undefined, { month: "short" });
  const day = date.getDate();

  if (date.getFullYear() === currentYear) {
    return `${month} ${day}`;
  }

  return `${month} ${day} ${date.getFullYear()}`;
}

export default function Timestamp(props: { date: string }) {
  const d = () => new Date(props.date);
  return (
    <span title={d().toLocaleString()}>
      {formatRelativeTime(d())}
    </span>
  );
}
