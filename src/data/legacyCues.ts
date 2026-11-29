// Frühere Standard-Anleitungen (Hash je Übung) – nur für die Migration:
// Gespeicherte Anleitungen, die einem früheren Standardtext entsprechen, werden auf den aktuellen Text gebracht.
// Selbst bearbeitete Anleitungen haben einen anderen Hash und bleiben unverändert.
export const LEGACY_CUES = new Set<string>(["ab-machine:1ahvy1t", "bayesian-curl:1htsqvg", "bench-dip:j4732o", "bench-dip:r5q298", "butterfly:y3v7x6", "cable-crunch:1e983c2", "cable-lateral:1tf3os4", "cable-row:2ntirx", "calf-raise:ixoh96", "chest-press:1qx8eip", "chest-supported-row:dudli0", "db-curl:snutax", "db-lateral:1j84mds", "db-lateral:52y13q", "dip-machine:1373o2q", "hammer-curl:ayb8ha", "home-curl:hbsyuf", "home-curl:hcvk0f", "home-goblet:m20mrt", "home-hammer:5hea3y", "home-lateral-db:fzhy46", "home-lateral-db:lavohr", "home-lateral:1yv10zs", "home-lateral:9075bx", "home-lateral:hzdc6p", "home-oh-ext:1qee3re", "home-oh-ext:1uzhtx5", "home-oh-ext:1vs8012", "home-reverse-fly:19ck2fw", "home-reverse-fly:1y37qvy", "home-row:ef6qu3", "home-sl-rdl:19t7xis", "home-sl-rdl:8oj9pq", "incline-press:1bpa73g", "inverted-row:pmacxv", "lat-pulldown-bar:ied7lf", "lat-pulldown:1nryyqk", "lat-pulldown:1vgp9bj", "leg-extension:1lopwi3", "leg-press:1vn96li", "leg-raise:uc1oll", "lunge:1nkaq4x", "nordic-curl:zc97hx", "overhead-ext:1kdytdv", "pike-pushup:16bf0zr", "preacher-curl:1w5jz5c", "pullup:knniel", "pushdown:qr1ti0", "pushup-decline:1s003as", "pushup-diamond:1h76m8m", "pushup-wide:1nbp61d", "pushup:1moyiit", "rdl:5t4kwb", "reverse-butterfly:1npfzm4", "reverse-butterfly:r6mahi", "reverse-cable-fly:4f3z3w", "seated-leg-curl:1wvryp7", "seated-leg-curl:jz4it7", "shoulder-press:1vkjjl7", "single-calf:13q1ebs", "single-hip-thrust:1nemza6", "split-squat:14bajke", "split-squat:1jho8pw"]);

export function cueHash(cues: string[]): string {
  const s = cues.join('\n');
  let x = 5381;
  for (let i = 0; i < s.length; i++) x = ((x * 33) ^ s.charCodeAt(i)) >>> 0;
  return x.toString(36);
}
