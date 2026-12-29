# ADR-0006: Laufzeitkontrollen für die Manifest-Pipeline (nach hoop.dev)

## Status

Angenommen (Operator, 2026-12-29). Umsetzung in zwei Schritten: `manifest-core` und
`installer-engine` in diesem Repo, die CLI in `scimbe/ct-agent` (`manifest activate`, `approve`,
`reconcile`, `plan`, `harness run`).

## Kontext

Die Pipeline prüft eine Aktivierung gründlich (Signatur, Ablauf, Vertrauensliste, Art, Vertrag,
Bundle-Hash, Compose-Prüfung, Sandbox), aber vier Dinge fehlen:

- **Kein Protokoll vor der Ausführung.** ct-agent meldet `manifest_install` erst nach der
  Aktivierung, und nur den Status. Wer was aktiviert hat, steht nirgends.
- **Keine Freigabe auf dem Zielrechner.** Die einzige menschliche Prüfung ist das Signieren
  beim Herausgeber.
- **Irreführende Ablehnung bei neueren Manifesten.** Ein Feld, das eine neuere Version signiert,
  ignoriert eine ältere beim Einlesen; danach scheitert die Signatur. Das ist sicher, sagt aber
  „Signatur ungültig“ statt „diese Version kennt X nicht“.
- **Laufende Aktivierungen werden nie neu geprüft.** Ein Compose-Dienst läuft nach `expires_at`
  und nach dem Entzug des Herausgebers weiter.

hoop.dev (`hoophq/hoop`, MIT, Stand 65870b8) löst die entsprechenden Fragen für Datenbank- und
API-Zugriffe von Agenten. Übernommen werden fünf Muster, nicht der Code und nicht das Produkt:
hoop prüft jede Anweisung im Datenpfad, die Pipeline prüft eine Installation.

## Entscheidung

### 1. Protokoll vor der Ausführung (hoop: `gate`, `audit`)

- `installer_engine::activate_gated` ruft einen Prüfpunkt auf, **nachdem** alles geprüft ist
  und **bevor** etwas aus dem Bundle läuft (`PreExecution`: verifiziertes Manifest,
  `manifest_id`, Herausgeber, Bundle-Hash, Projektname, unbekannte Schlüssel,
  Freigabegründe). Ein `Err` lehnt ab: `pre_execution_refused: <Grund>`.
- ct-agent schreibt dort einen Eintrag in ein Protokoll, an das nur angehängt wird (JSON Lines,
  `fsync`, Hash-Kette über `prev`). Er nennt `principal`, Manifest, Herausgeber, Bundle-Hash,
  Freigabe und Urteil. **Scheitert das Schreiben, wird die Aktivierung abgelehnt**: ein
  unprotokollierter Start ist der, den ein Angreifer will.
- Nach der Aktivierung folgt ein zweiter Eintrag mit dem Ergebnis.
- Pfad: `CT_MANIFEST_AUDIT_LOG`, sonst `<CT_MANIFEST_WORK_DIR>/.ct-agent-audit.jsonl` (aus
  einer Pflichtangabe abgeleitet, nicht geraten). `principal`: `CT_MANIFEST_PRINCIPAL`, sonst
  der Benutzer des Prozesses; der Eintrag nennt die Quelle.

### 2. Freigabe an die exakten Bytes, einmal nutzbar (hoop: Reviews)

- `ct-agent manifest approve` signiert mit einem Freigabeschlüssel
  (`CT_MANIFEST_APPROVER_KEY`) über `manifest_id`, Bundle-Hash, eine zufällige `approval_id`
  und `expires_at` (Domäne `ct-manifest-approval:v1`).
- Freigaben gelten nur, wenn `CT_MANIFEST_APPROVERS` gesetzt ist. Dann ist
  `CT_MANIFEST_APPROVAL_SCOPE=all|risky` Pflicht, ohne Vorgabe. `risky` verlangt eine Freigabe,
  wenn `installer_engine::approval_reasons` Gründe nennt (heute: `binary_executable`,
  `unsandboxed_allowed`); `all` verlangt sie immer. Die Gründe ergeben sich deterministisch aus
  Manifest und Sandbox-Ausnahme, ohne Sprachmodell.
- Der Prüfpunkt verlangt eine Freigabe (`CT_MANIFEST_APPROVAL`, Pfad zur Freigabe), die ein
  gelisteter Schlüssel signiert hat, die zu Manifest **und** Bundle-Hash passt und nicht
  abgelaufen ist. Er verbraucht sie, indem er `<WORK_DIR>/.ct-agent-approvals/<approval_id>`
  exklusiv anlegt; eine zweite Nutzung wird abgelehnt.
- Verbraucht wird vor der Ausführung. Scheitert die Aktivierung danach, ist die Freigabe
  trotzdem verbraucht. hoop reserviert und rechnet danach ab; das bleibt hier bewusst einfach.

### 3. Benannte Anforderungen (hoop: Fähigkeiten, `DisallowUnknownFields`)

- `ServiceManifest.requires` ist eine signierte Liste (Präsenz-Tag `4` nach `wasm`). Leer wird
  sie weder serialisiert noch in die Signatur aufgenommen, damit bleibt jedes bisherige Manifest
  byte-gleich.
- `SUPPORTED_REQUIREMENTS` ist eine **eingefrorene Grundlinie** und heute leer: `demo_prompt`,
  `environment` (Schema 1) und `wasm` sind älter als `requires`. Eine neue Fähigkeit bekommt dort
  ihren Namen in derselben Änderung, die sie umsetzt.
- Die Engine lehnt ein Manifest mit unbekannter Anforderung vor der Signaturprüfung ab und nennt
  sie (`unsupported_requirements`).
- Unabhängig davon nennt eine gescheiterte Signaturprüfung die JSON-Schlüssel, die diese Version
  nicht liest (`unknown_manifest_fields`). Der Präfix `invalid_signature_or_expired` bleibt.

### 4. Laufende Aktivierungen neu prüfen (hoop: Reload mit festem Ergebnis)

- `ct-agent manifest reconcile` prüft jede Aktivierung unter `CT_MANIFEST_WORK_DIR` gegen
  `expires_at` und die aktuelle Vertrauensliste. Die Markierung der Aktivierung speichert dafür
  zusätzlich `expires_at`, `installer_kind` und den Bundle-Hash.
- `CT_MANIFEST_ON_EXPIRY=stop|flag` ist Pflicht, ohne Vorgabe: Ob ein abgelaufener Dienst
  stoppt, entscheidet der Betreiber.
- Ergebnis je Aktivierung, als festes Vokabular: `valid`, `stopped`, `flagged`, `retry` (Stopp
  gescheitert), `unknown` (alte Markierung ohne Ablauf). Nur Compose hinterlässt einen laufenden
  Dienst; Binary und Wasm laufen begrenzt und sind beim Prüfen schon beendet.
- Jedes Ergebnis wird protokolliert (Muster 1). Exit 1 bei `retry`, 2 bei `flagged` oder
  `unknown`, sonst 0. Für den regelmäßigen Lauf ist ein Timer oder Cron vorgesehen.

### 5. `CT_MANIFEST_STRICT=1` (hoop: `-strict`)

Macht still Hingenommenes zum Fehler:

- unbekannte, unsignierte Manifest-Schlüssel;
- das veraltete `CT_REQUIRE_BINARY_SANDBOX`;
- Schalter mit einem anderen Wert als `1` (sie gelten heute still als aus);
- `CT_HARNESS_ALLOW_UNMARKED_BUNDLE=1`;
- `unknown` beim Neuprüfen.

Ausdrückliche Ausnahmen wie `CT_ALLOW_UNSANDBOXED=1` bleiben erlaubt; sie sind Entscheidungen,
keine Abweichungen. Ein anderer Wert als `1`, `0` oder leer für `CT_MANIFEST_STRICT` selbst ist
immer ein Fehler.

## Konsequenzen

- Ohne neue Variablen verhält sich die Pipeline wie bisher, nur mit Protokoll. Ein Protokoll, das
  nicht geschrieben werden kann, blockiert jetzt Aktivierungen; das ist gewollt.
- Ältere Versionen lehnen ein Manifest mit nicht leerem `requires` weiterhin über die Signatur ab.
  Erst ab dieser Version nennen sie den Grund.
- Die Hash-Kette zeigt Lücken und Änderungen im Protokoll, schützt es aber nicht gegen jemanden,
  der die ganze Datei ersetzt. Dafür muss das Protokoll den Rechner verlassen; das ist offen.
- Nicht übernommen wird hoops Prüfung jeder Anweisung im Datenpfad (Maskierung, Guardrails pro
  Anweisung). Das gehört, wenn überhaupt, zum Kanal und zu `ct-agent mcp`, nicht zum Manifest.
