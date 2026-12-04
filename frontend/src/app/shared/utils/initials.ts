// First letter of the first `count` words of a name, uppercased ("Ravi Kumar Singh" -> "RK").
export function initialsOf(name: string | null | undefined, count = 2): string {
  return (name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, count)
    .map(w => w.charAt(0).toUpperCase())
    .join('');
}
