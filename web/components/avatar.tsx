export function Avatar({ name, src, size = 34 }: { name: string; src?: string | null; size?: number }) {
  const hue = [...name].reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360;
  return <span className="person-avatar" style={{ width: size, height: size, background: `hsl(${hue} 48% 84%)` }} title={name}>{src ? <img src={src} alt={name} /> : <span>{name.split(' ').map(part => part[0]).slice(0, 2).join('').toUpperCase() || '?'}</span>}</span>;
}
