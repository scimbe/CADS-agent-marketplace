// Texte „Mein Guthaben“ / „Meine Auftraege“ (Teil konto-guthaben), de/en. Platzhalter {n} {m} {r} {p} {k} {preis} {d}.
export const GUTHABEN_TEXTS = {
  de: {
    h: "💳 Mein Guthaben", laden: "Guthaben wird geladen …", fehler: "Guthaben gerade nicht abrufbar.",
    karten: "Du kannst noch {n} Karten bauen.", karten1: "Du kannst noch 1 Karte bauen.", karten0: "Gerade ist keine Karte frei.",
    frei: "Frei: {r} von {m} Karten übrig.", planMonat: "Plan {p}: {r} von {m} Karten diesen Monat.", guthaben: "Dazu Guthaben: {n}.",
    bis: "Plan läuft bis {d}.", abgelaufen: "Plan endete am {d}. Dein Guthaben bleibt.",
    leer: "🎟️ Mehr Karten: Gutschein einlösen.", leerPlan: "🎟️ Mehr Karten: Gutschein einlösen oder Plan nehmen.",
    heuteVoll: "⏸️ Heute voll – morgen wieder.", laufend: "🔨 Gerade im Bau: {n} von {m}.",
    plaeneH: "Pläne", planZeile: "{p}: {k} Karten im Monat · {preis} im Monat", planWeg: "Einen Plan gibt es per Gutschein. Jederzeit kündbar.",
    plan: { frei: "Frei", plus: "Plus", familie: "Familie" },
    aH: "🧩 Meine Aufträge", aNone: "Noch keine Aufträge.", aFehler: "Aufträge gerade nicht abrufbar.", aOhne: "Ohne Titel",
    st: { bestaetigt: "📝 Bestätigt", wartet: "⏳ Wartet auf den Bau", laeuft: "🔨 Wird gebaut", fertig: "✅ Fertig", gescheitert: "❌ Nicht geklappt" },
    kosten: { vorgemerkt: "1 Guthaben vorgemerkt", gebucht: "1 Guthaben abgebucht", frei: "Nichts abgebucht" }, gemeldet: "gemeldet", behalten: "behalten"
  },
  en: {
    h: "💳 My credit", laden: "Loading credit …", fehler: "Credit can't be loaded right now.",
    karten: "You can build {n} more cards.", karten1: "You can build 1 more card.", karten0: "No card left right now.",
    frei: "Free: {r} of {m} cards left.", planMonat: "Plan {p}: {r} of {m} cards this month.", guthaben: "Plus credit: {n}.",
    bis: "Plan runs until {d}.", abgelaufen: "Plan ended on {d}. Your credit stays.",
    leer: "🎟️ More cards: redeem a voucher.", leerPlan: "🎟️ More cards: redeem a voucher or take a plan.",
    heuteVoll: "⏸️ Full today – back tomorrow.", laufend: "🔨 Building now: {n} of {m}.",
    plaeneH: "Plans", planZeile: "{p}: {k} cards a month · {preis} a month", planWeg: "A plan comes with a voucher. Cancel any time.",
    plan: { frei: "Free", plus: "Plus", familie: "Family" },
    aH: "🧩 My orders", aNone: "No orders yet.", aFehler: "Orders can't be loaded right now.", aOhne: "Untitled",
    st: { bestaetigt: "📝 Confirmed", wartet: "⏳ Waiting to be built", laeuft: "🔨 Being built", fertig: "✅ Done", gescheitert: "❌ Did not work out" },
    kosten: { vorgemerkt: "1 credit reserved", gebucht: "1 credit charged", frei: "Nothing charged" }, gemeldet: "reported", behalten: "kept"
  }
};
