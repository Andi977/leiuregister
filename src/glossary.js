/**
 * Small Estonian-English glossary for query expansion. Each group lists the
 * beginnings of words that mean the same thing in an investigation context.
 * A query word expands to the whole group only when it is one of these
 * beginnings followed by an ending of the same language (see search.js), so
 * "attacks" expands but "dayton" or "checksum" do not.
 *
 * The groups cover the vocabulary of the notes in the dataset and common OSINT
 * terms. They are not a translation dictionary. "file" and "fail" are left out
 * on purpose: the English "failed" would otherwise match the Estonian "fail".
 */
export const GLOSSARY = [
  { en: ['phish'], et: ['õngits'] },
  { en: ['domain'], et: ['domeen'] },
  { en: ['attack', 'incident'], et: ['rünnak', 'rünne', 'ründe', 'intsident'] },
  { en: ['register'], et: ['registreer'] },
  { en: ['encrypt'], et: ['šifreer', 'krüpteer'] },
  { en: ['decrypt'], et: ['dešifreer', 'dekrüpteer'] },
  { en: ['password'], et: ['parool', 'salasõna'] },
  { en: ['hash'], et: ['räsi'] },
  { en: ['login', 'logon'], et: ['sisselogimi', 'sisselogimine'] },
  { en: ['journal', 'logfile'], et: ['žurnaal', 'logifail'] },
  { en: ['night'], et: ['öösel', 'öine', 'öise'] },
  { en: ['message'], et: ['sõnum'] },
  { en: ['source'], et: ['allika', 'allikas'] },
  { en: ['confidence', 'unreliable', 'uncertain'], et: ['ebakindel', 'ebausaldusväärne'] },
  { en: ['verif', 'check'], et: ['kontroll'] },
  { en: ['user'], et: ['kasutaja'] },
  { en: ['username', 'handle'], et: ['kasutajanim'] },
  { en: ['alias', 'pseudonym'], et: ['pseudonüüm', 'varjunim', 'hüüdnim'] },
  { en: ['campaign'], et: ['kampaania'] },
  { en: ['address'], et: ['aadress'] },
  { en: ['email', 'e-mail'], et: ['e-post', 'meiliaadress'] },
  { en: ['wallet'], et: ['rahakot'] },
  { en: ['crypto'], et: ['krüpto'] },
  { en: ['leak'], et: ['leke', 'lekki', 'leki'] },
  { en: ['chat'], et: ['vestlus'] },
  { en: ['export'], et: ['eksport'] },
  { en: ['suspicious'], et: ['kahtlane', 'kahtlas'] },
  { en: ['malware'], et: ['pahavara', 'kahjurvara'] },
  { en: ['case'], et: ['juhtum'] },
  { en: ['found'], et: ['leiti', 'leitud'] },
  { en: ['three'], et: ['kolm'] },
  { en: ['day'], et: ['päev'] },
  { en: ['same'], et: ['sama'] },
  { en: ['repeated'], et: ['korduv'] },
  { en: ['before'], et: ['enne'] },
]

/** Inflectional and common derivational endings a glossary word may take. */
export const ENDINGS = {
  en: ['', 's', 'es', 'ed', 'd', 'ing', 'ings', 'er', 'ers', 'ion', 'ions', 'y', 'ies', 'ied',
    'ication', 'ications', 'ying'],
  et: ['', 'a', 'd', 'e', 'i', 'u', 't', 's', 'l', 'ga', 'ks', 'le', 'lt', 'na', 'ni', 'st', 'ta', 'de', 'te',
    'id', 'is', 'il', 'ile', 'ilt', 'ist', 'isse', 'iga', 'ide', 'iks', 'ed', 'es', 'el', 'ele', 'est',
    'ad', 'as', 'al', 'ast', 'asse', 'aga', 'aid', 'ud', 'ut', 'ute', 'us', 'use', 'used', 'ust',
    'ne', 'se', 'sed', 'sel', 'sest', 'seks', 'si', 'ste', 'sse', 'ja', 'jad', 'ti', 'tud', 'iti', 'itud',
    'imine', 'ine', 'isi',
    'ise', 'ised', 'iste', 'nud', 'mine', 'mise', 'misi'],
}
