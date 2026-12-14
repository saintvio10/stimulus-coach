#!/usr/bin/env bash
# Verbindliche Regressionstests vor jedem Deployment (lokal und in GitHub Actions).
# Ein Test gilt als fehlgeschlagen bei Exit-Code ≠ 0 oder wenn seine Ausgabe
# „✗“ (Einzelprüfung rot) bzw. „FEHLER“ (Szenario-Fehler) enthält.
# Tests mit privaten Fixtures (fixtures/export.json, gitignored) überspringen sich
# selbst mit „NICHT ausgeführt“ – das wird hier sichtbar aufgelistet.
set -u
cd "$(dirname "$0")/.."
fail=0; passed=0; skipped=(); smoke=()
run() {
  local f="$1" out code
  out=$(npx tsx "$f" 2>&1); code=$?
  if [ $code -ne 0 ] || grep -qE '✗|FEHLER' <<<"$out"; then
    echo "::error file=$f::Regressionstest fehlgeschlagen (exit $code)"
    echo "── $f ──"; grep -nE '✗|FEHLER|Error|error' <<<"$out" | head -40
    [ $code -ne 0 ] && tail -20 <<<"$out"
    fail=$((fail+1))
  else
    passed=$((passed+1))
    grep -q 'NICHT ausgeführt' <<<"$out" && skipped+=("$f")
    # Skripte ohne eigene Prüfmarken sind Demonstrationsausgaben: hier nur Absturzprüfung.
    grep -qE '✗|FEHLER' "$f" || smoke+=("$f")
    echo "✓ $f  $(tail -1 <<<"$out" | cut -c1-90)"
  fi
}
for f in scripts/*-test.ts; do run "$f"; done
run scripts/scenarios.ts
echo
echo "Bestanden: $passed · Fehlgeschlagen: $fail"
for s in "${skipped[@]+"${skipped[@]}"}"; do echo "Übersprungen (privates Fixture fehlt): $s"; done
[ ${#smoke[@]} -gt 0 ] && echo "Nur Absturzprüfung (keine Einzelprüfungen): ${smoke[*]}"
[ $fail -eq 0 ]
