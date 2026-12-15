// Ersetzt für den Speicher-Prüfstand zwei Module durch Nachbauten (nur in Tests, nie in der App):
// idb-keyval → IndexedDB-Nachbau mit einstellbarer Schreibverzögerung, @supabase/supabase-js → Cloud-Nachbau
const map = {
  'idb-keyval': new URL('./fake-idb.mjs', import.meta.url).href,
  '@supabase/supabase-js': new URL('./fake-supabase.mjs', import.meta.url).href,
};
export async function resolve(spec, ctx, next) {
  if (map[spec]) return { url: map[spec], shortCircuit: true };
  return next(spec, ctx);
}
