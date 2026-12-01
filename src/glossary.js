/**
 * Small Estonian-English glossary for query expansion. Each group lists word
 * beginnings that mean the same thing in an investigation context. A query
 * word that starts with one of them also matches the others.
 *
 * The groups cover the vocabulary of the notes in the dataset and common OSINT
 * terms. They are not a translation dictionary.
 */
export const GLOSSARY = [
  ['phish', 'õngits'],
  ['domain', 'domeen'],
  ['attack', 'incident', 'rünnak', 'rünnet', 'ründe', 'intsident'],
  ['register', 'registreer'],
  ['encrypt', 'šifreer', 'krüpteer'],
  ['decrypt', 'dešifreer', 'dekrüpteer'],
  ['file', 'fail'],
  ['password', 'parool', 'salasõna'],
  ['hash', 'räsi'],
  ['login', 'log in', 'sign-in', 'sisselogim', 'sisse logi'],
  ['journal', 'logfile', 'žurnaal', 'logifail'],
  ['night', 'öösel', 'öine', 'öise'],
  ['message', 'sõnum'],
  ['source', 'allika', 'allikas'],
  ['confidence', 'unreliable', 'uncertain', 'ebakindel', 'ebausaldusväärne'],
  ['verif', 'check', 'kontrolli', 'kontroll'],
  ['user', 'kasutaja'],
  ['username', 'handle', 'kasutajanim'],
  ['alias', 'pseudonym', 'pseudonüüm', 'varjunim', 'hüüdnim'],
  ['campaign', 'kampaania'],
  ['address', 'aadress'],
  ['email', 'e-mail', 'e-post', 'meiliaadress'],
  ['wallet', 'rahakot'],
  ['crypto', 'krüpto'],
  ['leak', 'leke', 'lekki', 'leki'],
  ['chat', 'vestlus'],
  ['export', 'eksport'],
  ['suspicious', 'kahtlane', 'kahtlas'],
  ['malware', 'pahavara', 'kahjurvara'],
  ['case', 'juhtum'],
  ['found', 'leiti', 'leitud'],
  ['three', 'kolm'],
  ['day', 'päev'],
  ['same', 'sama'],
  ['repeated', 'korduv'],
]
