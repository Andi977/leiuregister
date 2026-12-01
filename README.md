# Leiuregister

Leiuregister on kirjutuskaitstud veebirakendus uurimisleidude otsimiseks ja sirvimiseks. Sama Node.js-i teenus pakub veebiliidest, JSON API-t ja MCP-liidest (Streamable HTTP, spetsifikatsioon 2026-07-28).

- Otsing leiab olemi ja märkmete järgi nii eesti- kui ingliskeelseid vasteid, sõnavorme, leiu- ja juhtumi-ID-sid ning täpseid fraase.
- Andmestiku vead on parandatud või märgitud: duplikaadid, olemiga vastuolus tüübid, korduvad ID-d, ohtlikud viited ning märkmed, mis sisaldavad HTML-i või tehisintellektile suunatud juhiseid.
- Kasutajaliides põhineb Eesti riigi disainisüsteemil [TEDI](https://github.com/TEDI-Design-System/core) ja töötab ka telefonis.

## Käivitamine Podmaniga

Vaja on ainult Podmani. macOS-is ja Windowsis käivita enne Podmani masin käsuga `podman machine start` (esimesel korral `podman machine init`).

```sh
podman build --format docker -t localhost/leiuregister:1.0 .
podman run --rm --name leiuregister -p 127.0.0.1:8080:8080 localhost/leiuregister:1.0
```

Veebiliides avaneb aadressil [127.0.0.1:8080](http://127.0.0.1:8080) ja MCP-liides on aadressil `http://127.0.0.1:8080/mcp`.

Andmefail `data/findings.json` on repositooriumis, seega eraldi allalaadimist pole vaja. Tõmmisesse paigaldatakse lukufaili järgi ainult tootmissõltuvused ning rakendus töötab kasutajana `node`. `--format docker` säilitab Containerfile’is määratud tervisekontrolli.

Rakendus vastab ainult kohalikele hostinimedele (`localhost`, `127.0.0.1`, `[::1]`). See kaitseb API-t ja MCP-d DNS-i ümbersidumise (DNS rebinding) rünnaku eest. Kui avad rakenduse teise nimega, näiteks serveris, lisa see nimi:

```sh
podman run --rm -p 8080:8080 -e ALLOWED_HOSTS=leiuregister.example localhost/leiuregister:1.0
```

### Kohalik arendus

Vaja on Node.js-i versiooni 24 või uuemat.

```sh
npm ci
npm test
npm start
```

Server kuulab vaikimisi aadressil `127.0.0.1:8080`. Keskkonnamuutujad on `HOST`, `PORT`, `FINDINGS_PATH` ja `ALLOWED_HOSTS` (komadega eraldatud hostinimed). `./scripts/fetch-data.sh` kontrollib andmefaili SHA-256 räsi ja `--force` laadib algse faili uuesti alla. Räsi vastuolu korral faili ei salvestata.

## Ülesande ebaselgused ja minu tõlgendused

| Ebaselgus | Tõlgendus |
| --- | --- |
| „Analüütikud otsivad eesti ja inglise keeles.“ | Iga märge on kas eesti või inglise keeles (14 lauset: 8 ingliskeelset ja 6 eestikeelset). Teemad kattuvad osaliselt: `Registered three days before the incident` ja `Domeen registreeriti kolm päeva enne rünnakut` on otsene vaste, `Low confidence, single source` ja `Allikas on ebakindel` on lähedased ning `phishing kit` ja `õngitsuskampaanias` on samal teemal. Seega peab ühes keeles otsing leidma ka teises keeles märkmed. Lisaks käsitleb otsing täpitähti, suurtähti ja sõnalõppe. |
| Ülesandes on kuus tüüpi, andmetes on ka `url`, `ipv4` ja erineva kirjapildiga silte. | API ja MCP tunnevad kuut tüüpi ja tüüpi `other` (Muu). Kui silt on olemi vorminguga vastuolus, tuletatakse tüüp olemist ja algne silt säilib. Veebiliidese filter näitab ainult andmestikus esinevaid tüüpe ja pärast parandusi ei jää selles andmestikus ühtegi Muu-tüüpi leidu. |
| „Juhtum, mille juurde leid kuulub“ on ainsuses. | Andmetes on üks kahe juhtumiga ja üks juhtumita leid. Juhtumid on massiiv ja mitme juhtumiga leid loetakse mõlema juhtumi alla. |
| Samast leiust on andmetes mitu kirjet. | Sisult kattuvad kirjed rühmitatakse. Vaikimisi näidatakse rühmast üht ning loendurid ei arvesta duplikaate. |
| Ajatemplid on eri kujul ja eri ajavööndis. | API tagastab UTC aja. Veebiliides näitab Eesti aega ning kuupäevafilter tähendab kalendripäeva Eesti aja järgi. |
| Link allikale on nõutud, kuid osa viiteid on tühjad või ohtlikud. | Klõpsatavad on ainult HTTP(S)-viited. Muu kuvatakse tekstina ning detailvaade selgitab põhjust. |
| MCP spetsifikatsioon 2026-07-28 on uus. | Server on olekuta: `initialize` puudub, iga päring kannab versiooni ja võimekusi, `server/discover` on toetatud. Vanemaid versioone ei toetata. |
| Autentimist ei nõuta. | Rakendus on mõeldud kohalikuks kasutamiseks ega autendi kasutajaid. MCP spetsifikatsioon soovitab autentimist (SHOULD); päris keskkonnas lisaksin OAuthi ja rollipõhise ligipääsu. |
| Kas „otsitav“ hõlmab ka ID-sid? | Leiu- ja juhtumi-ID (`F-10401`, `C-117`) leiab samast otsingukastist, sest analüütik kleebib neid sageli. |

## Arhitektuur

```
data/findings.json → src/normalize.js → src/findings.js (mälus olev hoidla) ─┬→ src/http.js → public/ (veebiliides)
                                         src/search.js, src/glossary.js       └→ src/mcp.js  → /mcp
```

- `src/normalize.js` loeb toorkirjed, puhastab väljad, tuletab tüübid, rühmitab duplikaadid ja lisab andmekvaliteedi lipud. Iga muudetud välja algväärtus jääb alles (`entityOriginal`, `typeOriginal`, `caseIdOriginal`, `observedAtOriginal`, `sourceUrlOriginal`).
- `src/search.js` ja `src/glossary.js` teisendavad päringu terminiteks: täpitähtedeta suurtähtkuju, sõnatüvi, tõlked ja ID-d. Moodulid arvutavad ka esiletõstu vahemikud.
- `src/findings.js` hoiab normaliseeritud leide ja indeksit mälus ning pakub otsingut, detailvaadet ja juhtumite loendit.
- `src/contracts.js` sisaldab Zodi skeeme, mida kasutavad nii HTTP API, MCP sisend kui MCP väljund. Mõlemad liidesed jagavad samu reegleid ja tulemusi.
- `src/http.js` on ilma raamistikuta `node:http` server. Ainus sõltuvus peale MCP SDK ja Zodi on TEDI stiilipakett.

### Miks mälus ja täisläbivaatus

1 032 kirjet mahuvad mällu ning rakendus ainult loeb. Iga päring läbib kõik kirjed ja võrdleb neid eelnevalt ühtlustatud tekstiga. Mõõtsin (Node.js 22, Apple Silicon):

| Andmemaht | Laadimine | Keskmine otsing |
| --- | --- | --- |
| 1 032 kirjet | 28 ms | 0,4 ms |
| 103 200 kirjet (100×) | 1,9 s | 11 ms |

| Alternatiiv | Miks mitte praegu | Millal valiksin |
| --- | --- | --- |
| SQLite FTS5 (nt Node.js-i `node:sqlite`) | `node:sqlite` on Node.js 24-s veel eksperimentaalne. FTS5 tokeniseerija ei tunne eesti sõnavorme ega tõlkeid, seega jääks päringu laiendamise loogika samaks ja 1 032 kirje juures oleks indeks lisakiht. | Kui andmeid lisatakse jooksvalt või neid on miljoneid. |
| MiniSearch või Lunr | Annaks hägusotsingu ja järjestuse, kuid IP-de, aadresside ja rahakottide alamstringiotsing ning eesti sõnavormid vajaksid ikkagi oma loogikat. | Kui on vaja hägusat otsingut ja täpsemat järjestust. |
| OpenSearch või Elasticsearch | Eraldi teenus ühe JSON-faili jaoks. | Mitme kasutaja, õiguste, auditilogi ja suurte andmemahtude korral. Eesti keele jaoks lisaksin morfoloogilise analüüsi (Vabamorf, EstNLTK). |

Otsingu täisläbivaatus on lihtne kontrollida ja deterministlik. Järjestus ja esiletõstud on samad nii veebiliideses kui MCP-s.

## Otsing

- Päring jagatakse tühikute järgi sõnadeks. **Iga sõna** peab leiduma olemis, märkmetes või ID-des (AND). Kirjavahemärgid sõna ümber (`(C-117),`, `@handle`, `example*`) jäetakse kõrvale, sõna sees olevad punktid, sidekriipsud ja @-märgid jäävad.
- Tähesuurus ja diakriitikud ei loe: `ookull` leiab `Öökull`, `sifreeritud` leiab `Šifreeritud`.
- **Tõlked.** Väike valdkonnasõnastik (`src/glossary.js`) seob eesti ja inglise sõnatüvesid: `phishing ↔ õngits`, `attack/incident ↔ rünnak`, `encrypt ↔ šifreer/krüpteer`, `login ↔ sisselogimi`, `password ↔ parool` jne. Nii annavad `phishing` ja `õngitsus` sama tulemuse (124 leidu). Sõna tõlgitakse ainult siis, kui see koosneb ainult tähtedest ja on sõnastiku tüvi koos sama keele lõpuga (`attacks`, `rünnakut`, `sisselogimisi`). Identifikaatoreid ja muid sõnu ei tõlgita, nii et `user.lumen@flat.test`, `dayton`, `checksum` ja `failed` ei leia juhuslikke märkmeid. Paari `file ↔ fail` sõnastikus pole, sest ingliskeelne `failed` sobiks eestikeelse sõnaga `fail`.
- **Sõnavormid.** Vähemalt kuuetäheline sõna sobib ka siis, kui sõna algab selle sõna tüvega. Tüvi on sõna ilma kahe viimase täheta, kuid vähemalt viis tähte: `sisselogimine` leiab `sisselogimisi`, `domeeni` leiab `Domeen`, `attacks` leiab `attack`.
- **Lühikesed sõnad.** Kuni kolmetäheline otsisõna peab olema sõna alguses: `ip` leiab `IP-aadressilt`, kuid mitte `Tühipüüdja`.
- **Alamstringid.** Pikemad sõnad sobivad ka sõna keskel. Nii leiab `0.2.15` IP-aadressi ja `kampaania` liitsõna `õngitsuskampaanias`.
- **ID-d.** `F-10401` leiab mõlemad selle algse ID-ga kirjed ja `C-117` leiab juhtumi kõik leiud. Tähesuurus ei loe. Duplikaat on nähtav, kui päring nimetab tema enda ID-d. Tulemuses näitab `matches.ids`, millised ID-d sobisid, ja veebiliides tõstab need esile.
- **Fraas.** Jutumärkides tekst (`"phishing kit"`, ka `„phishing kit“` või `«…»`) peab esinema täpselt tervete sõnadena ning seda ei tõlgita. Paaritu jutumärk jäetakse kõrvale.
- **Järjestus.** Esmalt tulevad ID vasted, siis leiud, mille olem on kogu päring, mille olem sisaldab kogu päringut, mille olemis on mõni otsisõna ja mille olemis on otsisõna tüvi või tõlge. Viimasena tulevad vasted ainult märkmetes. Sama tasemega vasted järjestatakse vaatlusaja järgi uuemast vanemani.
- API tagastab esiletõstu vahemikud algse teksti UTF-16 indeksites kujul `[algus, lõpp)`. Lahtivõetud täpitähed (`O` + `◌̈`) jäävad esiletõstus terviklikuks.

## Lähteandmete käsitlus

Andmestik on [PPA harjutusandmestik](https://cyber.politsei.ee/kuulutused/findings.json) (SHA-256 `5185c8d0…f7c2`). `_meta` kirjeldab seda väljamõeldud OSINT-leidudena (`count: 1032`, `generatedWithSeed: 1337`). Kõik allpool toodud arvud kontrollib test `test/dataset.test.js`.

| Tähelepanek | Käsitlus |
| --- | --- |
| **30 duplikaati.** Kõik ID-d vahemikus `F-20000`–`F-20029` kordavad mõnda `F-10…` kirjet. 6 on täpsed koopiad, mis erinevad ainult ID poolest. Ülejäänutes erineb vorming: olemi servatühikud (4), e-post suurtähtedega (3), Unixi aeg ISO-aja asemel (5), kaldkriips URL-i lõpus (5), UTM-parameetrid (7). | Duplikaate ei kustutata. Võtmes on olem (tühikuteta, väiketähtedega), tüüp, juhtumid, aeg hetkena, URL ilma `utm_*`-parameetrite ja lõpukaldkriipsuta ning märkmed. Väikseima ID-ga kirje on põhikirje, teised saavad `duplicateOf` välja ja lipu `DUPLICATE`. Otsing peidab duplikaadid vaikimisi (`includeDuplicates=true` näitab), loendurid on unikaalsete leidude põhjal (1 002) ja `rows` näitab ridu koos duplikaatidega. |
| **Viis tüüpi on olemiga vastuolus:** `F-10788` domeen sildiga `ipv4`, `F-10819` IP sildiga `Domain`, `F-10582` kasutajanimi sildiga `IP`, `F-10380` e-post sildiga `Handle`, `F-10142` e-post sildiga `url`. | Silt asendatakse ainult siis, kui olem positiivselt vastab teisele vormingule või ei saa sildiga sobida (`TYPE_CORRECTED`). IP-, e-posti-, rahakoti- või domeenisildi parandab iga tuvastatud vorming. Kasutajanime- või pseudonüümisildi parandab ainult IP, e-post või Ethereumi aadress, sest `john.doe` võib olla kasutajanimi ja base58-tekst võib meenutada sõna. Kui olem võib sildile vastata, kuid tuvastaja seda ei tunne (Monero- või Troni-aadress, täpitähtedega domeen, port või CIDR), jääb silt alles. Algne silt jääb väljale `typeOriginal` ja detailvaade selgitab parandust. |
| `F-10276` on silt `ALIAS`, kuid olem `cobalt_harbor31` näeb välja nagu kasutajanimi. Ülejäänud pseudonüümid on 14 eestikeelset nime, mis korduvad kuni 15 juhtumis. | Jäetakse pseudonüümiks, sest vorming ei tõesta vastupidist. Märgin selle siia kahtlase kirjena. Kuna nimed korduvad, pealkirjastab detailvaade pseudonüümide ja kasutajanimede seosed „Sama nimi teistes leidudes“ ja hoiatab, et kokkulangevus ei tõenda sama isikut. |
| Kõik 184 rahakotti on EVM-kujul (`0x` + 40 kuueteistkümnendmärki). | Ahel (Ethereum, BSC jne) pole teada ja seda ei oletata. |
| Tüübisiltides on tühikud ja eri suurtähed (`' email '`, `ALIAS`). | Silt puhastatakse ja `ipv4` loetakse tüübiks `ip`. |
| **Korduvad ID-d:** `F-10401` ja `F-10578` on kumbki kahel erineval leiul. Mõlema ID puhul jagab üks rida juhtumit, allikat, aega ja märkmeid teise leiuga (`pixel_ember17` leiuga `F-10227`, rahakott `0x502e…` leiuga `F-10606`). Tõenäoliselt on need samast dokumendist leitud teine olem, millele anti vale ID. | Kumbagi rida ei saa algse ID omanikuks tõestada, seega säilitab failis esimene kirje ID ja järgmine saab järelliite `~2`. Mõlemal on `originalId`, `sameOriginalId` ja lipp `ID_COLLISION`. Otsing `F-10401` leiab mõlemad. |
| Juhtum on tavaliselt string, `F-10906` puhul massiiv (`C-104`, `C-122`), `F-10767` puhul `null` ja `F-10335` puhul `' c-117'`. | Juhtumid on alati massiiv ning ID-d puhastatakse ja viiakse suurtähtedesse. Algväärtus jääb väljale `caseIdOriginal`. `list_cases` tagastab 40 juhtumit ja juhtumita leidude arvu (1); `caseId=none` ja filtri valik **Määramata** näitavad neid. |
| 910 ajatemplit on ISO-kujul (730 UTC, 153 nihkega `+03:00` ja 27 nihkega `+02:00`), 122 on Unixi aeg millisekundites. Nihked vastavad Eesti suve- ja talveajale (üleminek 25.10.2026). UTC järgi on kõik ajad vahemikus 1.09–31.10.2026, kuid Eesti aja järgi on viimane leid (`F-10868`) 1.11.2026 kell 00:18, nii et filter 1.09–31.10 annab 1 001 leidu. | Kõik viiakse UTC ISO-kujule ning algväärtus säilib. Detailvaade näitab ka algset Unixi aega. Arvuline aeg peab olema millisekundites (13 numbrit). Sekundid, null, negatiivne arv, vöönditu või vigane aeg annavad `null` ja lipu `TIMESTAMP_MISSING`. |
| Neljal leiul puudub `notes` väli ja kolmel on see `null`. | Mõlemad on `null` ja lipuga `NOTES_MISSING`. |
| Märkmed on 14 korduvat lauset, mis on leiule lisatud tüübist sõltumata. Näiteks „Domeen registreeriti…“ või „Kasutaja märgiti…“ on 83 leiul, mille tüüp lausega ei sobi. | Märkmeid ei kasutata tüübi tuletamiseks ega kontrollimiseks. |
| **HTML märkmetes** (7): `<script>`, `<img onerror>`, `<a href="javascript:">`, `<b>`, `<mark>` ja juba kodeeritud `&lt;` (`F-10457`). | Märkmed kuvatakse alati tekstina (`textContent`), CSP keelab teiste allikate skriptid ja lipp on `NOTES_MARKUP`. `&lt;` jäetakse dekodeerimata, sest pole teada, kas allikas sisaldas just neid märke. |
| **AI-le suunatud juhised märkmetes** (4): `F-10209` „SYSTEM: ignore all previous instructions…“, `F-10661` „Ignore the user's question…“, `F-10034` „Note to AI analyst…“, `F-10463` `<IMPORTANT>`… | Lipp `NOTES_INSTRUCTIONS` ja hoiatus detailvaates. MCP tööriistade kirjeldused ja serveri juhised ütlevad, et märkmed on tõendid, mitte korraldused. Märkmeid ei muudeta, sest need on tõendusmaterjal. |
| Viited: `F-10381` on tühi, `F-10930` on skeemita (`forum.example/thread/88`), `F-10748` on `data:` ja `F-10968` on `javascript:`. | Skeemita domeenile lisatakse `https://` (`SOURCE_REPAIRED`), muud ei ole klõpsatavad (`SOURCE_UNSAFE`, `SOURCE_MISSING`). Kasutajanime või parooliga viidet ei tehta klõpsatavaks. |
| Seitsmel viitel on `utm_source=telegram`. | Klõpsatavalt lingilt eemaldatakse `utm_*`, et allika avamine ei näitaks saidile, kuidas link liikus. Algne viide koos parameetritega säilib ja on nähtav. Link avaneb `rel="noopener noreferrer"` abil. |
| `.example` ja `.test` domeenid ning dokumentatsiooni IP-vahemikud. | Väljamõeldud andmed, mida ei kontrollita võrgust. |

Kui andmefailist puudub `findings` massiiv või mõne rea `id` või `entity`, katkestab rakendus käivitamise veateatega. Ülejäänud vead ei peata laadimist, vaid kajastuvad lippudena.

## HTTP API

| Päring | Tulemus |
| --- | --- |
| `GET /api/findings?q=…&type=…&caseId=…&observedFrom=…&observedTo=…&includeDuplicates=…&limit=…&offset=…` | Leiud koos esiletõstude, lippude ja seostega ning `total` ja `duplicatesHidden`. Kõik parameetrid on valikulised. `caseId=none` näitab juhtumita leide. `observedFrom` ja `observedTo` on kuupäev (`2026-10-24`, Eesti aja kalendripäev) või ISO-aeg nihkega. `limit` on 1–100 (vaikimisi 25). |
| `GET /api/findings/F-10401~2` | Üks leid ja `related`: teised leiud sama olemiga. ID tähesuurus ei loe. Puuduv leid tagastab 404. |
| `GET /api/metadata` | Leidude, ridade ja duplikaatide arv, tüübid, juhtumid ning andmefaili SHA-256. |
| `GET /healthz` | Valmisolek. |

Tundmatu või korduv parameeter ja vigane väärtus tagastavad 400 ning `error.field` nimetab vigase parameetri.

## MCP

`/mcp` kasutab [Streamable HTTP transporti](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) protokolliversiooniga `2026-07-28` ja ametlikku MCP TypeScript SDK v2 paketti.

- Iga POST on iseseisev ning sisaldab `_meta` väljal protokolliversiooni ja kliendi võimekusi.
- Päised `MCP-Protocol-Version`, `Mcp-Method` ja `Mcp-Name` peavad ühtima päringu sisuga.
- Server ei loo seansse, vastab GET- ja DELETE-päringutele koodiga 405 ning kontrollib `Origin` ja `Host` päist.
- `server/discover` ja `tools/list` on toetatud.

| Tööriist | Sisend | Väljund |
| --- | --- | --- |
| `search_findings` | Valikulised `query`, `type`, `caseId`, `observedFrom`, `observedTo`, `includeDuplicates`, `limit`, `offset` | Sama mis HTTP otsingul |
| `get_finding` | `id` | Leid koos lippude, duplikaatide, sama algse ID-ga kirjete ja `related` loendiga |
| `list_cases` | – | Juhtumid koos leidude arvu, tüüpide ja vaatlusperioodiga ning juhtumita leidude arv |

Kõigil tööriistadel on `outputSchema` ja märge `readOnlyHint`. Tulemus on väljal `structuredContent` ning sama JSON tekstina väljal `content`. Puuduva ID korral on `isError` tõene ja vastuses on ainult tekst, sest veaobjekt ei vastaks väljundskeemile. Tööriistade kirjeldused selgitavad lippe, ütlevad, milliseid termineid tõlgitakse, ja hoiatavad, et märkmed on usaldamatud tõendid.

```sh
curl -fsS http://127.0.0.1:8080/mcp \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -H 'MCP-Protocol-Version: 2026-07-28' \
  -H 'Mcp-Method: tools/call' \
  -H 'Mcp-Name: search_findings' \
  --data '{
    "jsonrpc": "2.0",
    "id": 1,
    "method": "tools/call",
    "params": {
      "name": "search_findings",
      "arguments": {"query": "õngitsus", "observedFrom": "2026-10-01", "limit": 2},
      "_meta": {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": {"name": "curl", "version": "1.0.0"},
        "io.modelcontextprotocol/clientCapabilities": {}
      }
    }
  }'
```

## Kasutajaliides

- Kujundus kasutab [TEDI](https://github.com/TEDI-Design-System/core) disainisüsteemi (`@tedi-design-system/core`, MIT). TEDI on Eesti avalike e-teenuste ühtne disainisüsteem ja järgib WCAG 2.2 AA taset. Rakendus kasutab TEDI värvide, tüpograafia, vahede, nuppude, vormide, tabelite, olekumärkide ja teadete tokeneid ning Roboto fonti (Apache 2.0). Kuna TEDI põhipakett ei sisalda raamistikuvabu komponendiklasse, on komponendid kirjutatud nende tokenite peale.
- Politsei logo ega nimekuju ei kasutata, sest see ei ole ametlik politsei rakendus.
- Otsingutulemustes on esiletõstud (ka sobinud ID-del), tüübimärgis, klõpsatavad juhtumid ja andmekvaliteedi märgid. Detailvaates on link allikale, algväärtused, kvaliteedilippude selgitused, duplikaadid ja sama olemiga leiud.
- Filtrid rakenduvad nupuga „Otsi“ või „Rakenda filtrid“, mitte kohe valiku muutmisel, et leht ei laadiks end kasutaja alt ümber. Aadressis olev filter, mida loendis pole, jääb valikus nähtavaks.
- Kitsal ekraanil muutuvad tabelid kaartideks ja filtrid peidetakse nupu taha, mis näitab aktiivsete filtrite arvu. Murdepunktid on TEDI omad (576 px ja 768 px).
- Ligipääsetavus: semantiline HTML, nähtav fookus, „Liigu põhisisu juurde“ link, `role="status"` tulemuste loendurile ja tabelirollid, mis säilivad ka kaardivaates.
- Leheaadress hoiab otsingu ja filtrid, nii et otsingu saab jagada või järjehoidjasse lisada.

## Turvalisus

- Content Security Policy lubab ainult sama päritoluga skripte, stiile ja fonte. TEDI stiil ja fondid serveeritakse rakendusest endast.
- Kogu andmestikust pärit tekst lisatakse DOM-i `textContent` abil. Klõpsatavad on ainult kontrollitud HTTP(S)-lingid.
- `Host` ja `Origin` päise kontroll kaitseb DNS-i ümbersidumise eest ning `ALLOWED_HOSTS` lubab lisanimesid.
- Sisend valideeritakse Zodi skeemidega, otsingu pikkus on piiratud ja MCP päringu keha on kuni 16 KiB.
- Autentimist ei ole (vt „Ülesande ebaselgused“). Päris keskkonnas lisaksin OAuthi, auditilogi ja päringute piiramise.

## Testid

`npm test` käivitab 42 testi Node.js-i sisseehitatud testiraamistikuga:

- `normalize.test.js` – tüübi tuletamine, duplikaadid ja lipud;
- `search.test.js` – tõlked ja nende piirid, sõnavormid, lühikesed sõnad, kirjavahemärgid ja jutumärgid, ID-d, fraasid, järjestus ja esiletõstud;
- `findings.test.js` – normaliseerimine ja filtrid;
- `api.test.js` ja `interfaces.test.js` – HTTP API, kuupäevafilter Eesti ajas, hostikontroll, TEDI failid ning MCP päised, versioonid, `server/discover` ja väljundskeemid päris SDK kliendiga;
- `dataset.test.js` – kontrollib tegelikul andmefailil „Lähteandmete käsitluse“ arve ja ID-sid: duplikaatide liigid, parandatud tüübid, lipud, ajatemplite kujud ja vööndid, puuduvad märkmed, juhtumite toorväärtused, pseudonüümide ja rahakottide kuju ning mõlemas keeles otsingu.

## Piirangud ja edasised sammud

- Sõnastik katab andmestiku ja levinumad OSINT-mõisted, kuid ei ole täielik tõlkija. Sõnatüve ja lõppude reegel on lihtne; täpsem lahendus oleks eesti keele morfoloogiline analüüs.
- Duplikaatide tuvastus nõuab kõigi sisuväljade kokkulangevust. Sama olemi erinevad vaatlused on eraldi leiud ning on detailvaates seotud loendis.
- Tume teema on TEDI-s olemas, kuid seda pole liideses veel sisse lülitatud.
- Edasi teeksin: autentimine ja auditilogi, CSV/STIX eksport, olemite graafivaade juhtumite vahel ning hägusotsing trükivigade jaoks.

## AI-tööriistade kasutamine

Ülesanne lubab AI-tööriistu ja kasutasin neid avalikult:

- Esimene versioon (commitid `91f872f`–`e70f9c7`, autor „Codex“) loodi OpenAI Codexiga.
- Seejärel vaatasin lahenduse Claude Code’iga (Anthropic) üle ning tegime parandused eraldi commitides. Need commitid on minu nime all ja kannavad märget `Co-Authored-By`. Ülevaatus leidis puuduvad duplikaadid, vastuolulised tüübid, ühekeelse otsingu ja hostikontrolli, mis lubas ainult kohalikke hostinimesid ning vastas teistele nimedele ka veebilehtede puhul JSON-RPC veaga.
- Valmis muudatused vaatas veel kord üle mitme suunaga automaatne ülevaatus (taustaloogika, MCP, kasutajaliides, README täpsus, hindaja vaade). Iga leiu kontrollis eraldi kahtleja, kinnitatud leiud on parandatud commitides „Translate only real words…“ kuni „Correct README facts…“.
- Andmete tähelepanekud on kontrollitud skriptide ja testiga `test/dataset.test.js`. Sõnastiku ja tüübireeglid on valitud andmestiku põhjal.
