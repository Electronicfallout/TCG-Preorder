// Event-Planer: Anleitung und FAQ. Jeder Eintrag ist [Überschrift, HTML]. Beschriftungen müssen zu planer.js passen.
export const ANLEITUNG = [
  ['In fünf Minuten startklar', `<ol>
    <li>Öffne in den Vorbestellungen das Menü „Mehr“ und klick auf „Event-Planer“. Oben rechts steht dein Name, so wie du in der App angemeldet bist.</li>
    <li>Unter <a href="#termine">Termine</a> siehst du alles, was ansteht: wiederkehrende Turniere und einzelne Events.</li>
    <li>Klick einen Termin an, um ihn anzusehen oder zu ändern, und drück „Speichern“.</li>
    <li>Alle Zuständigen sehen deine Änderung unter <a href="#aenderungen">Änderungen</a>.</li>
    <li>Unter <a href="#aufgaben">Zu erledigen</a> steht, was auf Homepage, Asana, Webshop und in den Turnierprogrammen noch einzutragen ist.</li></ol>
    <p><b>Die wichtigste Regel:</b> Jede Änderung zuerst hier eintragen, dann erst an den anderen Stellen nachziehen.</p>`],
  ['Einmalig einrichten', `<ol>
    <li>Unter <a href="#einstellungen">Einstellungen</a> die Personen prüfen. Die Mitarbeiter aus den Vorbestellungen sind schon da, weitere kannst du anlegen.</li>
    <li>Bei „Immer informieren“ die Person anhaken, die jede Änderung wissen muss, zum Beispiel für Homepage und Social Media.</li>
    <li>Bei jedem Spiel die Zuständigen anhaken. Es können auch mehrere sein.</li>
    <li>Schließtage eintragen. An diesen Tagen entfallen alle Serien von selbst.</li>
    </ol><p>Eine eigene Anmeldung braucht der Planer nicht. Er läuft überall, wo die Vorbestellungen verbunden sind.</p>`],
  ['Ein neues Event anlegen', `<ol>
    <li>Unter „Termine“ auf <a href="#neu">Neues Event</a> klicken und eine Vorlage wählen, zum Beispiel „Prerelease“. Uhrzeit, Startgeld und Format sind dann ausgefüllt.</li>
    <li>Name und Datum eintragen. Findet dasselbe Event öfter statt, mit „Weiteres Datum mit denselben Angaben“ gleich alle Tage eintragen.</li>
    <li>Den Stand wählen: „Platzhalter“ für eine Idee, „Noch nicht genehmigt“, solange intern das OK fehlt, „Reserviert, wartet auf Zusage“, wenn der Tag fix ist und nur noch der Hersteller zusagen muss, und „Fixiert“, wenn es sicher stattfindet.</li>
    <li>Auf „Event anlegen“ drücken.</li></ol>
    <p>Einzutragen ist ein Event erst mit dem Stand „Fixiert“. Dann erscheint es mit allen Orten unter „Zu erledigen“.</p>`],
  ['Ein Event ändern oder absagen', `<p>Event anklicken, Feld ändern, „Speichern“. Danach siehst du, wer informiert wird. War das Event schon irgendwo eingetragen, geht dort der Haken wieder auf und du siehst den alten und den neuen Wert.</p>
    <p>Zum Absagen den Stand auf „Abgesagt“ setzen. Der Planer erinnert dann an jeden Ort, an dem es schon steht. „Löschen“ ist nur für versehentlich angelegte Events gedacht.</p>`],
  ['Wiederkehrende Turniere (Serien)', `<p>Eine Serie ist ein Turnier, das jede Woche oder einmal im Monat stattfindet. Du findest sie unter <a href="#vorlagen">Vorlagen und Serien</a>.</p><ul>
    <li><b>Nur ein Termin ist anders:</b> Den Termin anklicken, „Nur einen Termin“ ist schon gewählt, ändern und speichern.</li>
    <li><b>Ab einem Tag gilt für alle etwas Neues:</b> „Ganze Serie ab einem Tag“ wählen, den Tag eintragen und ändern. Frühere Termine bleiben, wie sie waren.</li>
    <li><b>Ein Termin fällt aus:</b> In der Serie unter „Nächste Termine“ auf „Absagen“ drücken. Mit „Doch spielen“ nimmst du das zurück.</li>
    <li><b>Die Serie endet:</b> Unter „Name, Orte und Ende“ den letzten Tag eintragen.</li></ul>
    <p>Fällt ein einzelnes Event auf denselben Tag wie eine Serie desselben Spiels, zeigt der Planer das beim Event an. Dort kannst du die Serie für diesen Tag gleich absagen.</p>`],
  ['Vorlagen (Presets)', `<p>Eine Vorlage füllt ein neues Event vor. Unter <a href="#vorlagen">Vorlagen und Serien</a> kannst du Vorlagen ändern und neue anlegen. Ein gelungenes Event wird mit „Als Vorlage speichern“ zur Vorlage.</p>
    <p>Wenn du eine Vorlage änderst, bleiben bereits angelegte Events gleich.</p>`],
  ['Eintragen und abhaken', `<ol>
    <li>Event oder Serie unter <a href="#aufgaben">Zu erledigen</a> anklicken.</li>
    <li>„Angaben kopieren“ drücken und auf der Homepage, in Asana oder im Turnierprogramm einfügen. Für den Webshop gibt es einen eigenen Text ohne Uhrzeit.</li>
    <li>Den Ort abhaken. Der Planer merkt sich, mit welchen Angaben du abgehakt hast.</li></ol>
    <p>Ändert sich später etwas, das an diesem Ort steht, erscheint er wieder als „nachziehen“.</p>`],
  ['Events per WhatsApp ankündigen', `<ol>
    <li>Unter <a href="#whatsapp">WhatsApp</a> steht, was gerade zu verschicken ist: eine Ankündigung ab sieben Tage vorher und eine Erinnerung ab dem Vortag. Wöchentliche Turniere kommen hier nicht vor.</li>
    <li>Text prüfen und bei Bedarf ändern. Gibt es ein Bild, zuerst „Bild kopieren“ drücken.</li>
    <li>„WhatsApp öffnen“ drücken, die Gruppen auswählen und senden.</li>
    <li>Danach „Verschickt, abhaken“ drücken, damit es niemand doppelt schickt.</li></ol>
    <p>Ändert sich das Event später oder wird es abgesagt, schlägt der Planer eine Korrektur vor. Der Ticket-Link wird einmal beim Event eingetragen.</p>
    <p>Am PC mit unserer Etron-Erweiterung liest der Planer dazu die freien Tickets aus Etron und ergänzt den Satz über die wenigen Tickets von selbst. Am Handy geht das nicht, dort hakst du den Satz an.</p>`],
  ['Den Wochenplan für Canva kopieren', `<ol>
    <li><a href="#woche">Wochenplan</a> öffnen. Die kommende Woche ist schon gewählt, alle fixierten Termine und Schließtage stehen da.</li>
    <li>Zeilen prüfen: ändern, ausblenden, verschieben oder ergänzen. Mit „künftig immer so“ merkt sich der Planer Namen und Emoji.</li>
    <li>Titel, Tage, Events und Uhrzeiten einzeln kopieren und in Canva in das jeweilige Textfeld einfügen. Besondere Zeilen dort färben.</li>
    <li>Einleitung anpassen und „Begleittext kopieren“ drücken, für Instagram und Facebook.</li></ol>
    <p>Ändert sich nach dem Kopieren ein Termin, steht oben, was in Canva nachzuziehen ist. Der Planer postet nichts selbst.</p>`],
  ['Bilder ablegen', `<p>Beim Event gibt es Plätze für drei fertige Bilder: Homepage, Beitrag und Story. Gestaltet wird weiter in Canva. Das fertige Bild als JPG oder PNG herunterladen und hier ablegen.</p>
    <p>Ändern sich danach Name, Datum, Beginn oder Startgeld, weist der Planer darauf hin, dass das Bild veraltet sein könnte.</p>`],
  ['Mit der Homepage vergleichen', `<ol>
    <li><a href="#abgleich">Homepage-Abgleich</a> öffnen und auf einen Zeitraum klicken. Es öffnet sich eine Seite mit viel Text.</li>
    <li>Dort Strg + A und Strg + C drücken.</li>
    <li>Im Planer in das Feld klicken, Strg + V drücken und „Vergleichen“ wählen.</li></ol>
    <p>Du siehst dann abweichende Uhrzeiten, fehlende Termine und Turniere an Schließtagen. Am einfachsten geht das am PC.</p>`],
];
export const FAQ = [
  ['Bekommen die Kollegen automatisch eine E-Mail?', `<p>Nein, derzeit nicht. Der Planer ist eine Seite im Browser und kann von selbst nichts verschicken. Jeder sieht neue Änderungen mit einer roten Zahl, sobald der Planer offen ist.</p>
    <p>Ist es dringend, wähle nach dem Speichern „E-Mail vorbereiten“ oder „Text für WhatsApp kopieren“. Abschicken musst du selbst.</p>`],
  ['Wer wird bei einer Änderung informiert?', `<p>Alle Zuständigen des Spiels und alle, bei denen „Immer informieren“ angehakt ist. Es spielt keine Rolle, wer die Änderung macht. Wechselt ein Event das Spiel, erfahren es die Zuständigen beider Spiele. Deine eigenen Änderungen zählen für dich nicht als neu.</p>`],
  ['Woher weiß ich, dass jemand die Änderung gelesen hat?', `<p>Unter „Änderungen“ steht bei jedem Eintrag, wer ihn schon gelesen hat. Gelesen heißt, dass die Person „Alle als gelesen markieren“ gedrückt hat.</p>`],
  ['Trägt der Planer Events selbst auf der Homepage, in Asana oder im Webshop ein?', `<p>Nein. Er sagt, was wo einzutragen ist, und liefert den Text dazu. Er ändert nirgends von selbst etwas.</p>`],
  ['Kann ich den Planer mit EventLink, Konami oder Play! Pokémon verbinden?', `<p>Eine direkte Verbindung haben wir bei keinem dieser Programme gefunden. Eintragen und abhaken geht von Hand. Für jedes Spiel kann unter „Einstellungen“ ein Vorlauf in Tagen stehen, bei Pokémon sind es 21. Nach diesem Tag wird „Zu erledigen“ gereiht.</p>`],
  ['Zwei Leute ändern gleichzeitig etwas. Geht etwas verloren?', `<p>Ändert ihr verschiedene Felder, bleiben beide Änderungen erhalten. Ändert ihr dasselbe Feld, gilt die spätere Eingabe. Beide stehen im Verlauf.</p>`],
  ['Was passiert ohne Internet?', `<p>Auf einem Gerät, das schon verbunden war, kannst du weiterarbeiten. Oben steht dann „Offline, wird später gespeichert“. Lass die Seite offen, bis wieder „Gespeichert“ dort steht. Bilder brauchen immer Internet.</p>`],
  ['Funktioniert der Planer am Handy?', `<p>Ja, im Browser. Die Vorbestellungen müssen auf dem Handy einmal mit dem Einladungscode verbunden sein. Nur der Homepage-Abgleich ist am PC bequemer.</p>`],
  ['Sieht man hier Kundendaten oder Vorbestellungen?', `<p>Im Planer selbst nicht. Er speichert in einer eigenen Datei und liest die Vorbestellungen nicht. Wer den Planer öffnen kann, hat aber auch Zugang zur App mit den Kundendaten, er ist also nur für Mitarbeiter gedacht. Bitte trag keine Namen oder Telefonnummern von Teilnehmern ein.</p>`],
  ['Warum steht im Webshop keine Uhrzeit?', `<p>Das ist Absicht. Die Uhrzeit steht auf der Eventseite der Homepage und muss so nur dort richtig sein. Eine geänderte Uhrzeit öffnet deshalb den Haken beim Webshop nicht.</p>`],
  ['Warum ist beim Kopieren das Datum leer?', `<p>Damit nie ein altes Datum stehen bleibt. Auch die Jahreszahl im Namen fällt beim Kopieren weg.</p>`],
  ['Für ein Event gibt es erst einen Zeitraum. Wie trage ich das ein?', `<p>Bei „Datum“ den ersten möglichen Tag und bei „Zeitraum bis“ den letzten möglichen Tag eintragen, Stand „Platzhalter“. Das Event steht dann oben unter „Noch ohne fixes Datum“ und unter „Zu erledigen“ mit „Datum festlegen“. Es gilt nirgends als fehlend.</p><p>Steht das Datum fest, trägst du es ein, leerst „Zeitraum bis“ und setzt den Stand auf „Fixiert“.</p>`],
  ['Der Termin ist reserviert, aber der Hersteller hat noch nicht zugesagt. Was wähle ich?', `<p>Den Stand „Reserviert, wartet auf Zusage“ und darunter den Hersteller. Der Tag gilt dann als belegt: Wer ein anderes Event auf diesen Tag legt, wird vorher gefragt. Auf Homepage und Webshop ist noch nichts einzutragen.</p><p>Unter „Zu erledigen“ steht „Zusage erfragen“. Nach dem Nachfragen beim Event auf „Heute nachgefragt“ drücken, dann erinnert der Planer erst in 14 Tagen wieder. Ist die Zusage da, den Stand auf „Fixiert“ setzen.</p>`],
  ['Der Shop hat an einem Tag geschlossen. Was ist zu tun?', `<p>Den Tag unter „Einstellungen“ als Schließtag eintragen. Alle Serien entfallen an diesem Tag. Bei einzelnen Events zeigt der Planer einen Hinweis, damit du sie verschiebst oder absagst.</p>`],
  ['Ein Turnier wechselt den Wochentag. Wie geht das?', `<p>Bei der alten Serie den letzten Tag eintragen und eine neue Serie mit dem neuen Wochentag anlegen. So bleiben die vergangenen Termine richtig.</p>`],
  ['Ich habe etwas falsch geändert. Wie komme ich zurück?', `<p>Im Verlauf des Events oder der Serie stehen der alte und der neue Wert. Trag den alten wieder ein und speichere.</p>`],
  ['Wird irgendwo eine Sicherung gemacht?', `<p>Die Daten liegen in der Dropbox, dort lassen sich ältere Stände der Datei „event-planer.json“ wiederherstellen. Unter „Einstellungen“ gibt es außerdem „Sicherung herunterladen“.</p>`],
  ['Ein Gerät ist verloren gegangen. Was jetzt?', `<p>Der Planer verwendet den Zugang der Vorbestellungen. Die Leitung trennt in der Dropbox unter „Verbundene Apps“ die App der Vorbestellungen. Das gilt dann für alle Geräte. Danach in den Vorbestellungen neu verbinden und den neuen Einladungscode auf den anderen Geräten eingeben. Der Planer läuft dann von selbst wieder.</p>`],
];
