# Leiuregister

Leiuregister on kirjutuskaitstud veebirakendus uurimisleidude otsimiseks ja sirvimiseks. Veebiliides ja MCP kasutavad sama Node.js-i teenust.

## Käivitamine Podmaniga

Vaja on Podmani ja andmete esmakordseks allalaadimiseks curl-i. macOS-is ja Windowsis käivita enne Podmani masin käsuga `podman machine start`. Kui masinat veel pole, loo see käsuga `podman machine init`.

```sh
./scripts/fetch-data.sh
podman build --format docker -t localhost/leiuregister:1.0 .
podman run --rm --name leiuregister -p 127.0.0.1:8080:8080 localhost/leiuregister:1.0
```

Ava veebiliides aadressil [127.0.0.1:8080](http://127.0.0.1:8080). MCP aadress on [127.0.0.1:8080/mcp](http://127.0.0.1:8080/mcp).

Koostamisel paigaldatakse lukufaili järgi tootmissõltuvused ja kopeeritakse andmefail tõmmisesse. Konteineris töötab rakendus kasutajana `node` ja leiud laetakse kettalt. Tõmmise Docker-vorming säilitab Containerfile’is määratud tervisekontrolli. Rakendus teenindab päringuid kohaliku ühenduse kaudu.

### Kohalik arendus

Vaja on Node.js-i versiooni 24 või uuemat.

```sh
./scripts/fetch-data.sh
npm ci
npm test
npm start
```

Vaikimisi kuulab server aadressil `127.0.0.1:8080` ja loeb faili `data/findings.json`. Vajadusel saab muuta keskkonnamuutujaid `HOST`, `PORT` ja `FINDINGS_PATH`. Testid kasutavad väikseid iseseisvaid andmenäiteid.

## Arhitektuur ja otsing

- `src/findings.js` normaliseerib faili käivitamisel. Leiud ja otsinguks ühtlustatud tekst asuvad mälus, detaili leidmiseks on ID-de `Map`. 1 032 kirje ja kirjutuskaitstud töövoo puhul on mälus läbivaatus lihtne, deterministlik ning ühe protsessiga käivitatav. Iga päring läbib kirjed ja järjestab sobivad leiud mälus.
- `src/http.js` serveerib JSON API-t ja `public/` kaustas olevat HTML-i, CSS-i ning JavaScripti. `src/mcp.js` kasutab ametliku MCP TypeScript SDK v2 serveri- ja Node.js-i pakette. Mõlemad liidesed kasutavad samu otsinguparameetreid ja leidude hoidlat.
- Päringu kõik tühikutega eraldatud osad peavad esinema olemis või märkmetes. Näiteks `ookull` leiab `Öökull`, `ongitsus` leiab sõna `õngitsuskampaanias` ning `phishing kit` leiab ingliskeelseid märkmeid. Otsing eirab tähesuurust ja diakriitikuid ning säilitab IP-aadresside, domeenide, e-posti ja kasutajanimede kirjavahemärgid. Otsing vastendab tekstis sisalduvaid sõnu ja sõnaosi.
- Esmalt kuvatakse olemi täpsed vasted, siis kogu päringuga osaliselt kattuvad olemid, seejärel vähemalt ühe otsisõnaga kattuvad olemid ja lõpuks ainult märkmetega sobivad leiud. Sama vastavusega read kuvatakse vaatlusaegade järgi uuemast vanemani, võrdse aja korral ID järgi. Tühja päringuga saab sirvida kõiki leide.
- API tagastab esiletõstu vahemikud algse kuvatava teksti UTF-16 indeksites. Iga paar tähistab kaasaarvatud algust ja väljaarvatud lõppu. Sellega kasutab veebiliides samu vasteid mis server.

## Lähteandmete käsitlus

[Politsei- ja Piirivalveameti harjutusandmestik](https://cyber.politsei.ee/kuulutused/findings.json) sisaldab 1 032 väljamõeldud leidu. Algne JSON laaditakse alla eraldi. Kontrollitud faili SHA-256 on `5185c8d002e78cfe70851230dc7a688b196b5b0d539ca3107269f3db94a3f7c2`.

| Tähelepanek andmestikus | Käsitlus |
| --- | --- |
| ID-d `F-10401` ja `F-10578` esinevad kumbki kahel erineval leiul. | Esimene kirje säilitab ID, failis järgnev saab järelliite `~2`. Mõlema algne ID säilib väljal `originalId`. Omistamine on lähtefaili järjekorra piires püsiv. |
| Osa erineva ID-ga ridadest kattub sisult. Kuuel lisareal kattuvad kõik muud väljad teise reaga. Kui URL-i päringuosa kõrvale jätta, leidub selliseid lisaridu 13. | Kõik 1 032 rida säilivad. Kattuvus võib kajastada eri käsitlusi või korduvaid vaatlusi ning on analüütikule nähtav. |
| Tüüpides on tühikuid, eri tähesuurusi, `ipv4` ja `url`. Osa liigitusi on olemiga vastuolus. Näiteks `F-10788` on domeen tüübiga `ipv4`. | Tüüp puhastatakse ja `ipv4` liidetakse tüübiga `ip`. `url` kuvatakse kategoorias **Muu**. Filtrid kasutavad puhastatud lähteklassifikatsiooni. Algne tüübisilt säilib ja olemist uut tüüpi ei tuletata. |
| Juhtum on tavaliselt string, ühel leiul kahe ID-ga massiiv ja ühel `null`. Ühes ID-s on tühik ja väiketäht. | Juhtumeid käsitletakse massiivina. ID-d puhastatakse ja viiakse suurtähtedesse. `list_cases` tuletab 40 juhtumit leidudest ning loendab mitme juhtumiga leiu igas seotud juhtumis. |
| 910 ajatemplit on vööndiga ISO-stringid ja 122 on Unixi aeg millisekundites. | API viib mõlemad UTC ISO-kujule, järjestus kasutab vaatlushetke ning veebiliides kuvab Eesti aega. Algne väärtus säilib. Vigane või vööndita ajatempel kuvatakse puuduvana. |
| Neli olemit algavad või lõpevad tühikuga. Neljal leiul puuduvad märkmed ja kolmel on need `null`. Osas märkmetest on HTML-i või MCP kliendile suunatud juhiseid. | Olemilt kärbitakse servatühikud. Puuduvad märkmed on `null`. Märkmed jäävad otsitavaks ja kuvatakse tekstina. MCP väljastab need andmetena. |
| Üks viide on skeemita, üks tühi ja kaks kasutavad HTTP(S)-ist erinevat skeemi. Seitsmel viitel on UTM-parameetrid. | Domeenikujulisele skeemita viitele lisatakse HTTPS. Klõpsatavaks sobivad ainult HTTP(S)-viited ilma kasutajatunnuste ja paroolideta. Algne viide ning selle päringuparameetrid säilivad. Allikas avaneb kasutaja klõpsuga. |

Allikate `.example` domeenid on näidisviited. Kui andmefailis puudub `findings` massiiv või rea `id` või `entity`, katkestab rakendus käivitamise veateatega. Andmefaili muutmisel loetakse see uuesti järgmisel käivitusel.

## HTTP API

| Päring | Tulemus |
| --- | --- |
| `GET /api/findings?q=ookull&type=alias&caseId=C-137` | Leiud, esiletõstude vahemikud ja sobivate leidude koguarv `total`. Kõik filtrid on valikulised. `limit` on 1–100 (vaikimisi 25) ja `offset` vaikimisi 0. |
| `GET /api/findings/F-10578~2` | Täielik leid otsingu tagastatud ID järgi. Puuduv leid tagastab 404. |
| `GET /api/metadata` | Leidude koguarv ning tüüpide ja juhtumite loendid koos loenduritega. |
| `GET /healthz` | Rakenduse valmisolek. |

## MCP

`/mcp` kasutab [Streamable HTTP transporti](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) versiooniga `2026-07-28`. Iga POST on iseseisev ning sisaldab protokolliversiooni ja kliendi võimekusi. Kliendi identiteedi edastamine on soovituslik. Kliendile on saadaval `server/discover` ja `tools/list`. Kiired lugemisoperatsioonid tagastavad JSON-vastuse.

| Tööriist | Argumendid |
| --- | --- |
| `search_findings` | Valikulised `query`, `type`, `caseId`, `limit`, `offset`. |
| `get_finding` | Kohustuslik `id`. |
| `list_cases` | Argumentideta. |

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
      "arguments": {"query": "ookull", "type": "alias", "limit": 2},
      "_meta": {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": {"name": "curl", "version": "1.0.0"},
        "io.modelcontextprotocol/clientCapabilities": {}
      }
    }
  }'
```

Tööriistad tagastavad väärtused väljal `structuredContent` ning sama JSON-i tekstina väljal `content`. Puuduva ID puhul on `isError` tõene. Rakendus on ette nähtud lokaalseks kasutamiseks. MCP kontrollib HTTP `Origin` päist ja server lubab kohalikke `Host` väärtusi.
